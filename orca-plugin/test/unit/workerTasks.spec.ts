import { expect } from "chai";
import * as path from "node:path";
import { createWorker } from "../../src/worker";
import { SPECS_LIST } from "../../src/protocol";
import type { SpecsListResponse } from "../../src/protocol";
import type { Clock } from "../../src/specs/watch";
import type { WatchHandle, Watcher } from "../../src/specs/ports";
import type { FileSystem } from "../../src/vendor/io/filesystem";

// 0039 T005: the worker's `specs.list` handler reads `open` from the request, defensively, and
// nothing of what it reads (task id, title, path, error text) reaches `orca.log` (Art. VI).

const SECRET = "SECRET-TITLE";
const ABS_PATH = "/Users/someone/private";
const TASK_ID = "T001";
const WT_PATH = "/w/a";
const DIR = "0001-first";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
async function flushMany(n = 30): Promise<void> {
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
  callbacks: Array<() => void> = [];
  watch(_dir: string, onEvent: () => void): WatchHandle {
    this.callbacks.push(onEvent);
    return { close: () => {} };
  }
}

class FakeHost {
  rows: Array<Record<string, unknown>> = [];
  async call(method: string): Promise<unknown> {
    if (method === "workspace.readContext") return { workspaceId: "a" };
    if (method === "workspace.list") return { workspaces: this.rows.map((r) => ({ ...r })), truncated: false };
    throw new Error(`unexpected host call ${method}`);
  }
}

type Handler = (input: unknown) => unknown;

class FakeOrca {
  handlers = new Map<string, Handler>();
  listeners = new Map<string, (payload: unknown) => unknown>();
  logs: string[] = [];
  readonly host = new FakeHost();
  readonly panels = {
    handle: (name: string, handler: Handler) => {
      this.handlers.set(name, handler);
      return { dispose: () => {} };
    },
    post: () => {},
  };
  readonly events = {
    on: (event: string, handler: (payload: unknown) => unknown) => {
      this.listeners.set(event, handler);
      return { dispose: () => {} };
    },
  };
  readonly log = (message: string) => void this.logs.push(message);
  /** The input goes to the handler exactly as given (no default), `undefined` included. */
  call(input?: unknown): Promise<SpecsListResponse> {
    return Promise.resolve(this.handlers.get(SPECS_LIST)!(input)) as Promise<SpecsListResponse>;
  }
}

/** In-memory FileSystem that records every method the worker calls on it (read-only by type). */
class FakeFs implements FileSystem {
  files = new Map<string, string>();
  denyTasks = false;
  touched = new Set<string>();
  setSpec(dir: string): void {
    this.files.set(path.join(WT_PATH, "specs", dir, "spec.md"), `# Feature specification: ${dir}\n\n**Status:** Approved\n**Branch:** feature/x\n`);
  }
  setTasks(dir: string, text: string): void {
    this.files.set(path.join(WT_PATH, "specs", dir, "tasks.md"), text);
  }
  async findFiles(folder: string, pattern: string): Promise<string[]> {
    this.touched.add("findFiles");
    const prefix = path.join(folder, "specs") + path.sep;
    return pattern === "specs/*/spec.md"
      ? [...this.files.keys()].filter((p) => p.startsWith(prefix) && p.endsWith("spec.md")).sort()
      : [];
  }
  async readFileText(p: string): Promise<string> {
    this.touched.add("readFileText");
    if (this.denyTasks && p.endsWith("tasks.md")) {
      throw Object.assign(new Error(`EACCES: permission denied, open '${p}' ${SECRET} ${ABS_PATH}`), { code: "EACCES" });
    }
    const text = this.files.get(p);
    if (text === undefined) throw Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
    return text;
  }
  async exists(p: string): Promise<boolean> {
    this.touched.add("exists");
    return this.files.has(p);
  }
}

const hostileTasks = `### ${TASK_ID} — ${SECRET} ${ABS_PATH}\n\n- **Status:** in_progress\n\n### T002 — second\n\n- **Status:** pending\n`;

function setup(opts: { tasks?: string; deny?: boolean } = {}) {
  const orca = new FakeOrca();
  const fs = new FakeFs();
  const watcher = new FakeWatcher();
  const clock = new FakeClock();
  orca.host.rows = [{ id: "a", kind: "worktree", name: "a", projectId: "p1", path: WT_PATH, branch: "a", hostId: "local" }];
  fs.setSpec(DIR);
  fs.setTasks(DIR, opts.tasks ?? hostileTasks);
  fs.denyTasks = opts.deny ?? false;
  const start = () => createWorker(orca, { fs, watcher, clock, dirExists: () => true });
  return { orca, fs, watcher, clock, start };
}

const wanted = (dir = DIR) => ({ open: [{ workspaceId: "a", specDirName: dir }] });
const specOf = (res: SpecsListResponse, dir = DIR) => res.groups[0].specs.find((s) => s.specDirName === dir)!;

describe("worker: specs.list reads `open` (0039 T005)", () => {
  let current: { deactivate(): Promise<void> } | undefined;
  afterEach(async () => {
    await current?.deactivate();
    current = undefined;
  });

  it("a call with { open } returns tasks on the requested row (in file order)", async () => {
    const { start, orca } = setup();
    current = await start();
    const res = await orca.call(wanted());
    const tasks = specOf(res).tasks;
    expect(tasks, "tasks").to.be.an("array");
    expect(tasks!.map((t) => t.id)).to.deep.equal([TASK_ID, "T002"]);
    expect(tasks![0].status).to.equal("in_progress");
  });

  for (const [label, input] of [
    ["no input", undefined],
    ["null", null],
    ["a string", "x"],
    ["an array", []],
    ["an empty object", {}],
    ["open that is not an array", { open: "x" }],
  ] as Array<[string, unknown]>) {
    it(`a call with ${label} returns rows with no tasks key`, async () => {
      const { start, orca } = setup();
      current = await start();
      const res = await orca.call(input);
      expect(res.groups[0].specs.map((s) => s.specDirName)).to.deep.equal([DIR]);
      for (const spec of res.groups[0].specs) expect(spec).to.not.have.property("tasks");
    });
  }

  it("an old panel (no input) gets the 0037 answer byte for byte: epoch, rev, groups, truncated, and rows with no `tasks` key", async () => {
    const { start, orca } = setup();
    current = await start();
    const old = await orca.call();
    expect(Object.keys(old).sort()).to.deep.equal(["epoch", "groups", "rev", "truncated"]);
    expect(old.groups).to.have.length(1);
    expect(Object.keys(old.groups[0]).sort()).to.not.include("tasks");
    for (const row of old.groups[0].specs) expect(Object.keys(row)).to.not.include("tasks");
    // Whatever an old panel sends (or a new one sends that the worker cannot use) is the same JSON.
    const baseline = JSON.stringify(old);
    for (const input of [undefined, null, {}, [], "x", { open: [] }, { open: "x" }, { open: [null, 7, { workspaceId: "nope", specDirName: DIR }] }]) {
      expect(JSON.stringify(await orca.call(input)), JSON.stringify(input)).to.equal(baseline);
    }
    // A new panel's answer is the old answer plus `tasks` on the rows asked for, and nothing else.
    const asked = await orca.call(wanted());
    expect(asked.groups[0].specs[0].tasks, "tasks on the row asked for").to.be.an("array");
    const stripped = JSON.parse(JSON.stringify(asked)) as SpecsListResponse;
    for (const row of stripped.groups[0].specs) delete (row as { tasks?: unknown }).tasks;
    expect(stripped).to.deep.equal(JSON.parse(baseline));
  });

  it("`open` with a getter that throws is treated as no `open`, and the handler does not reject", async () => {
    const { start, orca } = setup();
    current = await start();
    const input = {};
    Object.defineProperty(input, "open", { enumerable: true, get: () => { throw new Error(SECRET); } });
    const res = await orca.call(input);
    expect(specOf(res)).to.not.have.property("tasks");
  });

  it("an input Proxy whose get throws does not reject the handler", async () => {
    const { start, orca } = setup();
    current = await start();
    const input = new Proxy({}, { get: () => { throw new Error(SECRET); }, has: () => { throw new Error(SECRET); } });
    const res = await orca.call(input);
    expect(specOf(res)).to.not.have.property("tasks");
  });

  it("an `open` array that is a Proxy that throws does not reject the handler", async () => {
    const { start, orca } = setup();
    current = await start();
    const open = new Proxy([], { get: () => { throw new Error(SECRET); } });
    const res = await orca.call({ open });
    expect(res.groups[0].specs).to.have.length(1);
  });

  it("a 10 000-item `open` answers (only the first 100 entries count)", async () => {
    const { start, orca, fs } = setup();
    fs.setSpec("0150-late");
    fs.setTasks("0150-late", hostileTasks);
    current = await start();
    await orca.call(); // wait for the first read
    await orca.call(); // and let the second spec land
    const open: Array<{ workspaceId: string; specDirName: string }> = [{ workspaceId: "a", specDirName: DIR }];
    for (let i = 1; i < 10_000; i++) open.push({ workspaceId: "a", specDirName: `9${String(i).padStart(3, "0")}-none` });
    open[150] = { workspaceId: "a", specDirName: "0150-late" };
    const started = Date.now();
    const res = await orca.call({ open });
    expect(Date.now() - started).to.be.lessThan(1000);
    expect(specOf(res).tasks, "inside the first 100").to.be.an("array");
    expect(specOf(res, "0150-late"), "beyond the first 100").to.not.have.property("tasks");
  });

  it("the first call still turns on the subscription, and the rev does not depend on `open`", async () => {
    const { start, orca } = setup();
    current = await start();
    const plain = await orca.call();
    const withOpen = await orca.call(wanted());
    expect(withOpen.rev).to.equal(plain.rev);
    expect(withOpen.epoch).to.equal(plain.epoch);
  });
});

describe("worker: tasks never reach the log or the disk (0039 T005, Art. VI)", () => {
  let current: { deactivate(): Promise<void> } | undefined;
  afterEach(async () => {
    await current?.deactivate();
    current = undefined;
  });

  /** Every line shape the worker may write: the event, then `key=value` of the whitelist only. */
  const LINE = /^spec-explorer: [a-z_]+( [A-Za-z]+=[A-Za-z0-9_.-]+)*$/;
  const KEYS = new Set(["worktrees", "specs", "failed", "specDirName", "code", "reason", "artifact"]);

  function expectCodesAndCounts(lines: string[]): void {
    for (const line of lines) {
      expect(line, `shape: ${line}`).to.match(LINE);
      for (const pair of line.split(" ").slice(2)) expect(KEYS.has(pair.split("=")[0]), `key of: ${line}`).to.equal(true);
    }
  }

  function expectNoTaskContent(lines: string[]): void {
    const all = lines.join("\n");
    for (const needle of [SECRET, TASK_ID, "T002", "second", ABS_PATH, "/Users", WT_PATH, "permission denied", "EACCES:", "tasks.md", "in_progress"]) {
      expect(all, `log must not contain ${needle}`).to.not.contain(needle);
    }
  }

  it("activation, a list, a list(open) and a change event log no task id, title or path", async () => {
    const { start, orca, fs, watcher, clock } = setup();
    current = await start();
    await orca.call();
    await orca.call(wanted());
    // A change event: the task file changes on disk, the watcher and the host both tell.
    fs.setTasks(DIR, hostileTasks.replace("in_progress", "blocked").replace("T002", "T003"));
    for (const cb of watcher.callbacks) cb();
    await orca.listeners.get("workspace.changed")!({ workspaceId: "a" });
    clock.advance(5000);
    await flushMany();
    const res = await orca.call(wanted());
    // The fixture really carried the content to the response (otherwise the test proves nothing).
    expect(JSON.stringify(res)).to.contain(SECRET);
    expect(orca.logs.length).to.be.greaterThan(0);
    expectNoTaskContent(orca.logs);
    expectCodesAndCounts(orca.logs);
    // The same set of lines as without `open`: counts only.
    expect(orca.logs).to.deep.equal(["spec-explorer: scan worktrees=1 specs=1 failed=0"]);
  });

  it("a hostile `open` is not logged either", async () => {
    const { start, orca } = setup();
    current = await start();
    await orca.call({ open: [{ workspaceId: `${SECRET}${ABS_PATH}`, specDirName: `../${SECRET}` }] });
    await orca.call({ open: new Proxy([], { get: () => { throw new Error(`${SECRET} ${ABS_PATH}`); } }) });
    expectNoTaskContent(orca.logs);
    expect(orca.logs.join("\n")).to.not.contain("open");
    expectCodesAndCounts(orca.logs);
  });

  it("a tasks.md that fails to read, with `open` requested, logs the code only and the row still lists as unknown", async () => {
    const { start, orca } = setup({ deny: true });
    current = await start();
    const res = await orca.call(wanted());
    await flushMany();
    const spec = specOf(res);
    expect(spec.specDirName).to.equal(DIR);
    expect(spec.status).to.equal("unknown");
    expect(spec.parseError, "sanitized, no message or path").to.not.match(/SECRET|\/Users|\/w\/|permission/);
    expectNoTaskContent(orca.logs);
    expect(orca.logs.join("\n")).to.contain("code=EACCES");
    expectCodesAndCounts(orca.logs);
  });

  it("the worker only reads: the fake fs sees no method but findFiles, readFileText and exists", async () => {
    const { start, orca, fs } = setup();
    current = await start();
    await orca.call(wanted());
    await flushMany();
    expect([...fs.touched].sort()).to.deep.equal(["exists", "findFiles", "readFileText"]);
    // FakeFs has no write method at all: a worker that tried one would throw. Pin that.
    for (const name of ["writeFile", "writeFileText", "mkdir", "rm", "unlink", "rename", "appendFile"]) {
      expect((fs as unknown as Record<string, unknown>)[name], name).to.equal(undefined);
    }
  });
});
