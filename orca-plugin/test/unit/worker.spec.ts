import { expect } from "chai";
import * as fsNode from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as worker from "../../src/worker";
import activate, { createWorker, deactivate, LIST_WAIT_MS, EXISTS_TIMEOUT_MS, START_TIMEOUT_MS } from "../../src/worker";
import { NodeFileSystem } from "../../src/specs/nodeFileSystem";
import { ARTIFACT_OPEN, SPECS_CHANGED, SPECS_LIST } from "../../src/protocol";
import type { SpecsListResponse } from "../../src/protocol";
import type { Clock } from "../../src/specs/watch";
import type { WatchHandle, WatchOptions, Watcher } from "../../src/specs/ports";
import type { FileSystem } from "../../src/vendor/io/filesystem";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
async function flushMany(n = 20): Promise<void> {
  for (let i = 0; i < n; i++) await flush();
}

class FakeClock implements Clock {
  now = 0;
  private next = 1;
  private timers = new Map<number, { at: number; fn: () => void }>();
  setTimeout = (fn: () => void, ms: number): number => {
    const id = this.next++;
    this.timers.set(id, { at: this.now + ms, fn });
    return id;
  };
  clearTimeout = (id: unknown): void => {
    this.timers.delete(id as number);
  };
  pending(): number {
    return this.timers.size;
  }
  advance(ms: number): void {
    const target = this.now + ms;
    for (;;) {
      let best: [number, { at: number; fn: () => void }] | undefined;
      for (const entry of this.timers) {
        if (entry[1].at <= target && (!best || entry[1].at < best[1].at)) best = entry;
      }
      if (!best) break;
      this.timers.delete(best[0]);
      this.now = best[1].at;
      best[1].fn();
    }
    this.now = target;
  }
}

class FakeWatcher implements Watcher {
  active = new Map<string, () => void>();
  closed: string[] = [];
  throwing = false;
  watch(dir: string, onEvent: () => void, _onError?: (e: Error) => void, _o?: WatchOptions): WatchHandle {
    if (this.throwing) throw new Error("watch unavailable");
    this.active.set(dir, onEvent);
    return { close: () => void this.closed.push(dir) };
  }
}

const FORBIDDEN = /^(terminal|secrets|storage)\./;

/** Host fake: answers the read calls and the two open calls; fails (and records) forbidden ones. */
class FakeHost {
  rows: Array<Record<string, unknown>> = [];
  focusId = "a";
  calls: Array<{ method: string; params: unknown }> = [];
  forbidden: string[] = [];
  async call(method: string, params?: unknown): Promise<unknown> {
    this.calls.push({ method, params });
    if (FORBIDDEN.test(method)) {
      this.forbidden.push(method);
      throw new Error(`forbidden host call ${method}`);
    }
    if (method === "workspace.readContext") return { workspaceId: this.focusId };
    if (method === "workspace.list") return { workspaces: this.rows.map((r) => ({ ...r })), truncated: false };
    if (method === "workspace.open") return { opened: true };
    if (method === "editor.open") return { opened: true };
    throw new Error(`unexpected host call ${method}`);
  }
  methods(): string[] {
    return this.calls.map((c) => c.method);
  }
}

type Handler = (input: unknown, ctx?: unknown) => unknown;

/** The slice of `orca` the worker uses; accessing anything else fails the test. */
class FakeOrca {
  handlers = new Map<string, Handler>();
  listeners = new Map<string, (payload: unknown) => unknown>();
  posts: Array<{ event: string; payload: unknown }> = [];
  logs: string[] = [];
  disposed: string[] = [];
  readonly host = new FakeHost();
  readonly panels = {
    handle: (name: string, handler: Handler) => {
      this.handlers.set(name, handler);
      return { dispose: () => void this.disposed.push(`handle:${name}`) };
    },
    post: (event: string, payload?: unknown) => void this.posts.push({ event, payload }),
  };
  readonly events = {
    on: (event: string, handler: (payload: unknown) => unknown) => {
      this.listeners.set(event, handler);
      return { dispose: () => void this.disposed.push(`event:${event}`) };
    },
  };
  readonly log = (message: string) => void this.logs.push(message);

  /** Same object, but any member the worker should not touch throws on access. */
  strict(): FakeOrca {
    const allowed = new Set(["host", "panels", "events", "log"]);
    return new Proxy(this, {
      get(target, key, receiver) {
        if (typeof key === "string" && !allowed.has(key) && !(key in target)) {
          throw new Error(`worker touched orca.${key}`);
        }
        return Reflect.get(target, key, receiver);
      },
    });
  }
  call(name: string, input?: unknown): Promise<any> {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`no handler ${name}`);
    return Promise.resolve(handler(input ?? {}, { panel: { id: "p1" }, signal: new AbortController().signal }));
  }
}

function row(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, kind: "worktree", name: id, projectId: "p1", path: `/w/${id}`, branch: id, hostId: "local", ...over };
}

function specText(title: string): string {
  return `# Feature specification: ${title}\n\n**Status:** Approved\n**Branch:** feature/x\n`;
}

/** In-memory FileSystem; `findFiles` can be held, `exists` can hang; it records every call. */
class FakeFs implements FileSystem {
  files = new Map<string, string>();
  findCalls: string[] = [];
  methodsCalled = new Set<string>();
  hangExists = false;
  private gates: Array<Promise<void>> = [];

  addSpec(worktreePath: string, dir: string, extra: string[] = []): void {
    this.files.set(path.join(worktreePath, "specs", dir, "spec.md"), specText(dir));
    for (const f of extra) this.files.set(path.join(worktreePath, "specs", dir, f), "x");
  }
  holdNextFind(): () => void {
    let release!: () => void;
    this.gates.push(new Promise<void>((resolve) => (release = resolve)));
    return release;
  }
  async findFiles(folder: string, pattern: string): Promise<string[]> {
    this.methodsCalled.add("findFiles");
    this.findCalls.push(folder);
    const prefix = path.join(folder, "specs") + path.sep;
    const answer =
      pattern === "specs/*/spec.md"
        ? [...this.files.keys()].filter((p) => p.startsWith(prefix) && p.endsWith("spec.md")).sort()
        : [];
    const gate = this.gates.shift();
    if (gate) await gate;
    return answer;
  }
  async readFileText(p: string): Promise<string> {
    this.methodsCalled.add("readFileText");
    const text = this.files.get(p);
    if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return text;
  }
  async exists(p: string): Promise<boolean> {
    this.methodsCalled.add("exists");
    if (this.hangExists && path.basename(p).endsWith(".md") && p.includes(`${path.sep}specs${path.sep}`)) {
      return new Promise<boolean>(() => {});
    }
    return this.files.has(p);
  }
}

function setup() {
  const orca = new FakeOrca();
  const fs = new FakeFs();
  const watcher = new FakeWatcher();
  const clock = new FakeClock();
  orca.host.rows = [row("a")];
  const start = (o: FakeOrca = orca) => createWorker(o, { fs, watcher, clock, dirExists: () => true });
  return { orca, fs, watcher, clock, start };
}

describe("worker: activate glue (T022)", () => {
  let current: { deactivate(): Promise<void> } | undefined;
  afterEach(async () => {
    await current?.deactivate();
    current = undefined;
  });

  it("exports activate only as the default export, and an optional deactivate", () => {
    expect(activate).to.be.a("function");
    expect(deactivate).to.be.a("function");
    expect((worker as Record<string, unknown>).activate).to.equal(undefined);
  });

  it("registers the specs.list and artifact.open handlers", async () => {
    const { orca, start } = setup();
    current = await start();
    expect([...orca.handlers.keys()].sort()).to.deep.equal([ARTIFACT_OPEN, SPECS_LIST].sort());
  });

  it("subscribes workspace.created, workspace.removed and workspace.changed", async () => {
    const { orca, start } = setup();
    current = await start();
    expect([...orca.listeners.keys()].sort()).to.deep.equal(
      ["workspace.changed", "workspace.created", "workspace.removed"],
    );
  });

  it("forwards a workspace event to the service (a created worktree shows up in specs.list)", async () => {
    const { orca, fs, start } = setup();
    fs.addSpec("/w/a", "0001-first");
    current = await start();
    orca.host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0002-second");
    await orca.listeners.get("workspace.created")!({ workspaceId: "b" });
    const out: SpecsListResponse = await orca.call(SPECS_LIST);
    expect(out.groups.map((g) => g.workspaceId)).to.deep.equal(["a", "b"]);
    expect(out.groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0002-second"]);
  });

  it("forwards onChanged as panels.post('specs.changed', { rev })", async () => {
    const { orca, fs, start } = setup();
    fs.addSpec("/w/a", "0001-first");
    current = await start();
    await orca.call(SPECS_LIST); // waits for the initial read
    const posts = orca.posts.filter((p) => p.event === SPECS_CHANGED);
    expect(posts.length).to.be.greaterThan(0);
    const last = posts[posts.length - 1].payload as { rev: number };
    expect(last).to.have.all.keys("rev");
    expect(last.rev).to.equal(((await orca.call(SPECS_LIST)) as SpecsListResponse).rev);
  });

  it("specs.list carries the epoch of this activation, and a new activation has another (rev restarts at 0)", async () => {
    const one = setup();
    one.fs.addSpec("/w/a", "0001-first");
    current = await one.start();
    const a: SpecsListResponse = await one.orca.call(SPECS_LIST);
    const a2: SpecsListResponse = await one.orca.call(SPECS_LIST);
    expect(a.epoch).to.be.a("string").and.not.equal("");
    expect(a2.epoch).to.equal(a.epoch);
    await current.deactivate();
    const two = setup();
    two.fs.addSpec("/w/a", "0001-first");
    current = await two.start();
    const b: SpecsListResponse = await two.orca.call(SPECS_LIST);
    expect(b.rev).to.equal(a.rev); // same data, same rev counter from 0 ...
    expect(b.epoch).to.not.equal(a.epoch); // ... which only the epoch tells apart
  });

  it("the specs.changed hint stays { rev } only (the panel fetches the data, and the epoch, with specs.list)", async () => {
    const { orca, fs, start } = setup();
    fs.addSpec("/w/a", "0001-first");
    current = await start();
    await orca.call(SPECS_LIST);
    for (const post of orca.posts.filter((p) => p.event === SPECS_CHANGED)) expect(post.payload).to.have.all.keys("rev");
  });

  it("specs.list right after activation has the rows of the first listing", async () => {
    const { orca, fs, start } = setup();
    fs.addSpec("/w/a", "0001-first");
    const release = fs.holdNextFind(); // the initial read is still in flight when start() resolves
    current = await start();
    expect(orca.host.methods()).to.include("workspace.list");
    let answered: SpecsListResponse | undefined;
    const pending = orca.call(SPECS_LIST).then((r) => (answered = r));
    await flushMany();
    expect(answered, "must wait for the read in flight").to.equal(undefined);
    release();
    await pending;
    expect(answered!.groups[0].specs.map((s) => s.specDirName)).to.deep.equal(["0001-first"]);
  });

  it("specs.list gives up waiting after the limit and answers what it has", async () => {
    const { orca, fs, clock, start } = setup();
    fs.addSpec("/w/a", "0001-first");
    const release = fs.holdNextFind();
    current = await start();
    let answered: SpecsListResponse | undefined;
    const pending = orca.call(SPECS_LIST).then((r) => (answered = r));
    await flushMany();
    expect(answered).to.equal(undefined);
    clock.advance(LIST_WAIT_MS);
    await pending;
    expect(answered!.groups[0].specs).to.deep.equal([]);
    release();
    await flushMany();
  });

  it("a start() that fails or hangs does not break activation (handlers stay)", async () => {
    const { orca, clock, start } = setup();
    orca.host.call = () => new Promise(() => {}) as Promise<never>; // workspace.list never answers
    let done = false;
    const activation = start().then((w) => {
      current = w;
      done = true;
    });
    await flushMany();
    expect(done).to.equal(false);
    clock.advance(START_TIMEOUT_MS); // the worker's own limit, before the service's 10 s
    await flushMany();
    expect(done, "activation must not wait for the service's own 10 s limit").to.equal(true);
    await activation;
    expect(done).to.equal(true);
    expect(orca.handlers.size).to.equal(2);
    expect(orca.logs.join("\n")).to.not.contain("/w/");
  });

  describe("artifact.open", () => {
    it("opens an existing artifact with a worktree-relative path, never an absolute one", async () => {
      const { orca, fs, start } = setup();
      fs.addSpec("/w/a", "0001-first", ["plan.md"]);
      current = await start();
      await orca.call(SPECS_LIST);
      const out = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0001-first", artifact: "plan" });
      expect(out).to.deep.equal({ opened: true });
      const open = orca.host.calls.find((c) => c.method === "editor.open")!;
      expect(open.params).to.deep.equal({ workspaceId: "a", path: "specs/0001-first/plan.md" });
      // The real host expects a params object on every call (the probe always sent one).
      expect(orca.host.calls.every((c) => typeof c.params === "object" && c.params !== null)).to.equal(true);
    });

    it("a spec.md deleted after the listing answers missing and triggers a re-read", async () => {
      const { orca, fs, start } = setup();
      fs.addSpec("/w/a", "0001-first");
      current = await start();
      await orca.call(SPECS_LIST);
      const reads = fs.findCalls.length;
      fs.files.delete(path.join("/w/a", "specs", "0001-first", "spec.md"));
      const out = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0001-first", artifact: "spec" });
      expect(out).to.deep.equal({ opened: false, reason: "missing" });
      expect(orca.host.methods()).to.not.include("editor.open");
      await flushMany();
      expect(fs.findCalls.length).to.be.greaterThan(reads);
      expect(orca.host.forbidden, "onStale must only re-read, never call the host's secrets/storage/terminal").to.deep.equal([]);
      const after: SpecsListResponse = await orca.call(SPECS_LIST);
      expect(after.groups[0].specs).to.deep.equal([]);
    });

    it("an exists that hangs answers host after 2 s, without re-reading", async () => {
      const { orca, fs, clock, start } = setup();
      fs.addSpec("/w/a", "0001-first");
      current = await start();
      await orca.call(SPECS_LIST);
      const reads = fs.findCalls.length;
      fs.hangExists = true;
      let out: unknown;
      const pending = orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0001-first", artifact: "spec" }).then((r) => (out = r));
      await flushMany();
      expect(out).to.equal(undefined);
      clock.advance(EXISTS_TIMEOUT_MS - 1);
      await flushMany();
      expect(out).to.equal(undefined);
      clock.advance(1);
      await pending;
      expect(out).to.deep.equal({ opened: false, reason: "host" });
      await flushMany();
      expect(fs.findCalls.length).to.equal(reads);
      expect(orca.host.methods()).to.not.include("editor.open");
    });

    it("an unknown worktree or spec is invalid and touches neither disk nor host", async () => {
      const { orca, fs, start } = setup();
      fs.addSpec("/w/a", "0001-first");
      current = await start();
      await orca.call(SPECS_LIST);
      const before = orca.host.calls.length;
      const out = await orca.call(ARTIFACT_OPEN, { workspaceId: "zzz", specDirName: "0001-first", artifact: "spec" });
      expect(out).to.deep.equal({ opened: false, reason: "invalid" });
      expect(orca.host.calls.length).to.equal(before);
    });
  });

  it("the first specs.list marks a panel as open: the scan fallback runs, and deactivate stops it", async () => {
    const { orca, fs, watcher, clock, start } = setup();
    watcher.throwing = true; // no watcher: only the scan timer observes the disk
    fs.addSpec("/w/a", "0001-first");
    const w = await start();
    await flushMany();
    expect(clock.pending(), "no panel yet: no scan").to.equal(0);
    await orca.call(SPECS_LIST);
    expect(clock.pending(), "panel open: scan timer").to.be.greaterThan(0);
    await w.deactivate();
    expect(clock.pending()).to.equal(0);
  });

  describe("deactivate", () => {
    it("closes watchers and timers, and disposes the handlers and subscriptions", async () => {
      const { orca, fs, watcher, clock, start } = setup();
      fs.addSpec("/w/a", "0001-first");
      const w = await start();
      await orca.call(SPECS_LIST);
      expect(watcher.active.size).to.be.greaterThan(0);
      [...watcher.active.values()][0]!(); // a file event: the debounce timer is pending
      expect(clock.pending(), "precondition: timers pending").to.be.greaterThan(0);
      await w.deactivate();
      expect(watcher.closed).to.have.members([...watcher.active.keys()]);
      expect(clock.pending()).to.equal(0);
      expect(orca.disposed).to.have.members([
        `handle:${SPECS_LIST}`,
        `handle:${ARTIFACT_OPEN}`,
        "event:workspace.created",
        "event:workspace.removed",
        "event:workspace.changed",
      ]);
      await w.deactivate(); // idempotent
    });

    it("the module deactivate() tears down what the default activate(orca) started", async () => {
      const orca = new FakeOrca();
      orca.host.rows = []; // no worktree: the real fs and watcher are never touched
      await activate(orca);
      expect(orca.handlers.size).to.equal(2);
      await deactivate();
      expect(orca.disposed.length).to.equal(5);
    });
  });

  describe("full session over the real fixtures (read-only)", () => {
    const FIXTURES = path.resolve(__dirname, "../../../vscode-extension/test/fixtures/specs");
    let root: string;
    beforeEach(() => {
      root = fsNode.mkdtempSync(path.join(os.tmpdir(), "aiadev-worker-"));
      for (const name of ["canonical", "with-clarifications"]) {
        fsNode.cpSync(path.join(FIXTURES, name), path.join(root, "specs", name), { recursive: true });
      }
    });
    afterEach(() => fsNode.rmSync(root, { recursive: true, force: true }));

    it("makes no write call on the FileSystem and no terminal/secrets/storage call on the host", async () => {
      const real = new NodeFileSystem();
      const used = new Set<string>();
      const fs = new Proxy(real, {
        get(target, key, receiver) {
          if (typeof key === "string") used.add(key);
          return Reflect.get(target, key, receiver);
        },
      }) as unknown as FileSystem;
      const orca = new FakeOrca();
      orca.host.rows = [row("a", { path: root })];
      const watcher = new FakeWatcher();
      const clock = new FakeClock();
      const w = await createWorker(orca.strict(), { fs, watcher, clock });
      const list: SpecsListResponse = await orca.call(SPECS_LIST);
      const dirs = list.groups[0].specs.map((s) => s.specDirName).sort();
      expect(dirs).to.deep.equal(["canonical", "with-clarifications"]);
      for (const artifact of ["spec", "plan", "tasks"]) {
        await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "canonical", artifact });
      }
      // A spec deleted after the listing: `missing` plus the onStale re-read, still read-only.
      fsNode.rmSync(path.join(root, "specs", "with-clarifications", "spec.md"));
      const gone = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "with-clarifications", artifact: "spec" });
      expect(gone).to.deep.equal({ opened: false, reason: "missing" });
      await orca.listeners.get("workspace.changed")!({});
      await orca.listeners.get("workspace.removed")!({});
      [...watcher.active.values()].forEach((emit) => emit());
      clock.advance(60_000);
      await flushMany();
      await w.deactivate();

      expect([...used].filter((k) => !["findFiles", "readFileText", "exists"].includes(k))).to.deep.equal([]);
      expect(orca.host.forbidden).to.deep.equal([]);
      const allowed = new Set(["workspace.list", "workspace.readContext", "workspace.open", "editor.open"]);
      expect(orca.host.methods().filter((m) => !allowed.has(m))).to.deep.equal([]);
      // Art. VI: no absolute path crossed the panel boundary.
      expect(JSON.stringify(list)).to.not.contain(root);
      expect(JSON.stringify(orca.posts)).to.not.contain(root);
      expect(orca.logs.join("\n")).to.not.contain(root);
    });
  });
});
