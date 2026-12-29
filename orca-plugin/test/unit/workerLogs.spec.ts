import { expect } from "chai";
import * as fsNode from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createWorker } from "../../src/worker";
import { logSafe } from "../../src/log";
import { NodeFileSystem } from "../../src/specs/nodeFileSystem";
import { HOST_TIMEOUT_MS, READ_TIMEOUT_MS, SYNC_RETRY_MS, SpecsService } from "../../src/specs/service";
import { ARTIFACT_OPEN, SPECS_LIST } from "../../src/protocol";
import type { SpecsListResponse } from "../../src/protocol";
import type { Clock } from "../../src/specs/watch";
import type { WatchHandle, Watcher } from "../../src/specs/ports";
import type { FileSystem } from "../../src/vendor/io/filesystem";

const SECRET = "SEGREDO-NAO-LOGAR";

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
  /** When set, `watch` throws an error with this errno code (a message with a path and the secret). */
  failWith: string | undefined;
  watch(dir: string): WatchHandle {
    if (this.failWith) throw Object.assign(new Error(`${this.failWith}: cannot watch '${dir}' ${SECRET}`), { code: this.failWith });
    return { close: () => {} };
  }
}

function row(id: string, p: string): Record<string, unknown> {
  return { id, kind: "worktree", name: id, projectId: "p1", path: p, branch: id, hostId: "local" };
}

class FakeHost {
  rows: Array<Record<string, unknown>> = [];
  failEditor = false;
  async call(method: string, _params?: unknown): Promise<unknown> {
    if (method === "workspace.readContext") return { workspaceId: "a" };
    if (method === "workspace.list") return { workspaces: this.rows, truncated: false };
    if (method === "workspace.open") return { opened: true };
    if (method === "editor.open") {
      if (this.failEditor) throw new Error(`host exploded at ${String(this.rows[0]?.path)} ${SECRET}`);
      return { opened: true };
    }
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
  call(name: string, input?: unknown): Promise<any> {
    return Promise.resolve(this.handlers.get(name)!(input ?? {}));
  }
}

/** Every key a log line may carry, and the only shape of value each may have. */
const LINE = /^spec-explorer: [a-z_]+( [A-Za-z]+=[A-Za-z0-9_.-]+)*$/;
const KEYS = new Set(["worktrees", "specs", "failed", "specDirName", "code", "reason", "artifact"]);

function expectOnlyAllowed(lines: string[]): void {
  for (const line of lines) {
    expect(line, `line shape: ${line}`).to.match(LINE);
    for (const pair of line.split(" ").slice(2)) {
      expect(KEYS.has(pair.split("=")[0]), `key of: ${line}`).to.equal(true);
    }
  }
}

describe("logSafe (T023)", () => {
  function capture(event: string, fields: Record<string, unknown>): string[] {
    const lines: string[] = [];
    logSafe((m) => lines.push(m), event, fields);
    return lines;
  }

  it("writes one line with the event and the allowed fields", () => {
    const lines = capture("scan", { worktrees: 2, specs: 7, failed: 1 });
    expect(lines).to.deep.equal(["spec-explorer: scan worktrees=2 specs=7 failed=1"]);
  });

  it("accepts specDirName in the NNNN-slug form, an errno or fixed code, and a reason of the open enum", () => {
    const lines = capture("open", { specDirName: "0037-orca-spec-explorer", code: "EACCES", reason: "host", artifact: "plan" });
    expect(lines).to.deep.equal([
      "spec-explorer: open specDirName=0037-orca-spec-explorer code=EACCES reason=host artifact=plan",
    ]);
    expect(capture("error", { code: "read_failed" })).to.deep.equal(["spec-explorer: error code=read_failed"]);
  });

  it("drops every field that is not allowed, whatever its type", () => {
    const lines = capture("scan", {
      worktrees: 1,
      title: `Title ${SECRET}`,
      path: "/abs/path/to/repo",
      message: `ENOENT: no such file ${SECRET}`,
      worktree: "ws-1",
      specs: "not-a-number",
      extra: { nested: SECRET },
    });
    expect(lines).to.deep.equal(["spec-explorer: scan worktrees=1"]);
  });

  it("drops an allowed key whose value is not of the allowed shape (a message or path in `code`)", () => {
    const hostile = {
      code: `EACCES: permission denied, open '/tmp/x/${SECRET}/spec.md'`,
      reason: "Could not read /tmp/x",
      specDirName: `../../${SECRET}`,
      artifact: "secrets",
      worktrees: -1,
      specs: 1.5,
      failed: Number.NaN,
    };
    const lines = capture("error", hostile);
    expect(lines).to.deep.equal(["spec-explorer: error"]);
  });

  it("accepts only the fixed implementation codes and errno-shaped tokens in `code`", () => {
    for (const code of ["read_failed", "check_failed", "start_timeout", "sync_timeout", "read_timeout", "watch_failed", "EACCES", "EMFILE", "ENAMETOOLONG"]) {
      expect(capture("error", { code }), code).to.deep.equal([`spec-explorer: error code=${code}`]);
    }
    for (const code of ["ESECRETPASSWORD", "read_the_secret_password_x", "secret", "eacces", "E", "ERR_FS_FILE_TOO_LARGE", "EACCES "]) {
      expect(capture("error", { code }), code).to.deep.equal(["spec-explorer: error"]);
    }
  });

  it("drops a specDirName that is not NNNN-slug, even if it looks harmless in other ways", () => {
    expect(capture("open", { specDirName: `0001-${SECRET}` })).to.deep.equal(["spec-explorer: open"]);
    expect(capture("open", { specDirName: "0001-has space" })).to.deep.equal(["spec-explorer: open"]);
    expect(capture("open", { specDirName: "x".repeat(300) })).to.deep.equal(["spec-explorer: open"]);
  });

  it("sanitizes the event name and never throws, not even with a throwing sink or getter", () => {
    expect(capture(`bad event ${SECRET}\n`, {})).to.deep.equal(["spec-explorer: unknown"]);
    expect(() => logSafe(() => { throw new Error("sink down"); }, "scan", { specs: 1 })).to.not.throw();
    const hostile = {};
    Object.defineProperty(hostile, "specs", { enumerable: true, get: () => { throw new Error(SECRET); } });
    expect(() => capture("scan", hostile as Record<string, unknown>)).to.not.throw();
  });
});

describe("SpecsService onError (T023)", () => {
  function parts() {
    const clock = new FakeClock();
    const host = new FakeHost();
    host.rows = [row("a", "/w/a")];
    const errors: Array<{ code: string; worktree?: string }> = [];
    return { clock, host, errors };
  }

  it("reports a read that times out with a code only, and keeps the service answering", async () => {
    const { clock, host, errors } = parts();
    const fs: FileSystem = {
      findFiles: () => new Promise<string[]>(() => {}),
      readFileText: async () => "",
      exists: async () => false,
    };
    const service = new SpecsService({
      host, fs, watcher: new FakeWatcher(), clock, dirExists: () => true,
      onError: (info) => void errors.push(info),
    });
    await service.start();
    clock.advance(READ_TIMEOUT_MS);
    await flushMany();
    expect(errors).to.deep.equal([{ code: "read_timeout", worktree: "a" }]);
    expect(service.list().groups).to.have.length(1);
    service.dispose();
  });

  it("reports a snapshot that throws: the errno token when there is one, else read_failed", async () => {
    const { clock, host, errors } = parts();
    host.rows = [row("a", "/w/a"), row("b", "/w/b")];
    const fs: FileSystem = {
      findFiles: async (folder) =>
        folder === "/w/a"
          ? ({ [Symbol.iterator]() { throw Object.assign(new Error(`EACCES open /w/a ${SECRET}`), { code: "EACCES" }); } } as unknown as string[])
          : (null as unknown as string[]),
      readFileText: async () => "",
      exists: async () => false,
    };
    const service = new SpecsService({
      host, fs, watcher: new FakeWatcher(), clock, dirExists: () => true,
      onError: (info) => void errors.push(info),
    });
    await service.start();
    await service.settled();
    expect(errors.map((e) => e.code).sort()).to.deep.equal(["EACCES", "read_failed"]);
    expect(JSON.stringify(errors)).to.not.contain(SECRET);
    expect(JSON.stringify(errors)).to.not.contain("/w/");
    service.dispose();
  });

  it("reports an unreadable spec file once per scan with its code, never the message or the path", async () => {
    const { clock, host, errors } = parts();
    const inner: FileSystem = {
      findFiles: async () => ["/w/a/specs/0001-x/spec.md", "/w/a/specs/0002-y/spec.md"],
      readFileText: async (p) => {
        throw Object.assign(new Error(`EACCES: denied, open '${p}' ${SECRET}`), { code: "EACCES" });
      },
      exists: async () => false,
    };
    const service = new SpecsService({
      host, fs: inner, watcher: new FakeWatcher(), clock, dirExists: () => true,
      onError: (info) => void errors.push(info),
    });
    await service.start();
    await service.settled();
    expect(errors).to.deep.equal([{ code: "EACCES", worktree: "a" }]);
    service.dispose();
  });

  it("reports a sync that timed out, and a throwing onError does not stop the retry", async () => {
    const { clock, host, errors } = parts();
    let hang = true;
    const realCall = host.call.bind(host);
    host.call = (method, params) => (hang ? new Promise<never>(() => {}) : realCall(method, params));
    const fs = new NodeFileSystem();
    const service = new SpecsService({
      host, fs, watcher: new FakeWatcher(), clock, dirExists: () => true,
      onError: (info) => {
        errors.push(info);
        throw new Error(`callback exploded ${SECRET}`);
      },
    });
    const started = service.start();
    await flushMany();
    clock.advance(HOST_TIMEOUT_MS);
    await started;
    expect(errors).to.deep.equal([{ code: "sync_timeout" }]);
    hang = false;
    clock.advance(SYNC_RETRY_MS);
    await flushMany();
    expect(service.list().groups.map((g) => g.workspaceId)).to.deep.equal(["a"]);
    service.dispose();
  });

  it("tells a watcher error that repeats once, with the code only", async () => {
    const { clock, host, errors } = parts();
    const handlers: Array<(e: Error) => void> = [];
    const watcher: Watcher = {
      watch: (_dir, _onEvent, onError) => {
        if (onError) handlers.push(onError);
        return { close: () => {} };
      },
    };
    const service = new SpecsService({
      host, fs: new NodeFileSystem(), watcher, clock, dirExists: () => true,
      onError: (info) => void errors.push(info),
    });
    await service.start();
    await flushMany();
    expect(handlers.length).to.be.greaterThan(0);
    const fail = (code?: string) => handlers.forEach((h) => h(Object.assign(new Error(`watch /w/a ${SECRET}`), code ? { code } : {})));
    fail("EMFILE");
    fail("EMFILE");
    fail();
    fail();
    await flushMany();
    expect(errors.map((e) => e.code)).to.deep.equal(["EMFILE"]);
    expect(JSON.stringify(errors)).to.not.contain(SECRET);
    service.dispose();
  });

  it("does not report a timeout caused by dispose()", async () => {
    const { clock, host, errors } = parts();
    host.call = () => new Promise<never>(() => {});
    const service = new SpecsService({
      host, fs: new NodeFileSystem(), watcher: new FakeWatcher(), clock, dirExists: () => true,
      onError: (info) => void errors.push(info),
    });
    const started = service.start();
    await flushMany();
    service.dispose();
    await started;
    expect(errors).to.deep.equal([]);
  });
});

describe("worker logs carry no spec content (T023, Art. VI)", () => {
  let root: string;
  let current: { deactivate(): Promise<void> } | undefined;

  beforeEach(() => {
    root = fsNode.mkdtempSync(path.join(os.tmpdir(), "aiadev-logs-"));
    const specs = path.join(root, "specs");
    // A readable spec whose title and body carry the secret; a sibling file and a directory too.
    const ok = path.join(specs, "0001-readable");
    fsNode.mkdirSync(ok, { recursive: true });
    fsNode.writeFileSync(
      path.join(ok, "spec.md"),
      `# Feature specification: ${SECRET}\n\n**Status:** Approved\n**Branch:** feature/${SECRET}\n\n${SECRET} corpo do texto\n`,
    );
    fsNode.writeFileSync(path.join(ok, `${SECRET}-notes.md`), `${SECRET}\n`);
    fsNode.mkdirSync(path.join(specs, `_${SECRET}`), { recursive: true });
    // Too large to read (over 512 KiB): becomes a parseError row.
    const big = path.join(specs, "0002-too-big");
    fsNode.mkdirSync(big, { recursive: true });
    fsNode.writeFileSync(path.join(big, "spec.md"), `# Feature specification: ${SECRET}\n${"x".repeat(512 * 1024 + 10)}`);
    // Unreadable: the fs throws EACCES with a message carrying path and secret.
    const denied = path.join(specs, "0003-denied");
    fsNode.mkdirSync(denied, { recursive: true });
    fsNode.writeFileSync(path.join(denied, "spec.md"), `# Feature specification: ${SECRET}\n`);
  });

  afterEach(async () => {
    await current?.deactivate();
    current = undefined;
    fsNode.rmSync(root, { recursive: true, force: true });
  });

  function hostileFs(): FileSystem {
    const real = new NodeFileSystem();
    return {
      findFiles: (f, p) => real.findFiles(f, p),
      exists: (p) => real.exists(p),
      readFileText: async (p) => {
        if (p.includes("0003-denied")) {
          throw Object.assign(new Error(`EACCES: permission denied, open '${p}' ${SECRET}`), { code: "EACCES" });
        }
        return real.readFileText(p);
      },
    };
  }

  async function boot() {
    const orca = new FakeOrca();
    orca.host.rows = [row("a", root)];
    const clock = new FakeClock();
    current = await createWorker(orca, { fs: hostileFs(), watcher: new FakeWatcher(), clock, dirExists: () => true });
    const list: SpecsListResponse = await orca.call(SPECS_LIST);
    await flushMany();
    return { orca, clock, list };
  }

  function expectNoLeak(lines: string[]): void {
    const all = lines.join("\n");
    expect(all, "secret").to.not.contain(SECRET);
    expect(all, "tmp path").to.not.contain(root);
    expect(all, "tmp name").to.not.contain(path.basename(root));
    expect(all, "file text").to.not.contain("corpo do texto");
    expect(all, "error message").to.not.contain("permission denied");
    expect(all, "error message").to.not.contain("larger than");
    expect(all, "title").to.not.contain("Feature specification");
    expect(all, "branch").to.not.contain("feature/");
    expectOnlyAllowed(lines);
  }

  it("a listing with failing reads logs only counts and codes", async () => {
    const { orca, list } = await boot();
    // The fixture really exercised the failures (otherwise the test proves nothing).
    const rows = list.groups[0].specs;
    expect(rows.map((r) => r.specDirName).sort()).to.deep.equal(["0001-readable", "0002-too-big", "0003-denied"]);
    expect(rows.filter((r) => r.parseError !== undefined)).to.have.length(2);
    expect(orca.logs.length).to.be.greaterThan(0);
    expectNoLeak(orca.logs);
    const joined = orca.logs.join("\n");
    expect(joined).to.contain("code=EACCES");
    expect(joined).to.contain("code=read_failed"); // the over-5-MiB refusal has no errno
  });

  it("logs one scan line with the counts, not one line per file", async () => {
    const { orca } = await boot();
    const scans = orca.logs.filter((l) => l.startsWith("spec-explorer: scan"));
    expect(scans).to.deep.equal(["spec-explorer: scan worktrees=1 specs=3 failed=2"]);
    expect(orca.logs.length).to.be.at.most(4);
  });

  it("a failing open logs the result and the specDirName only", async () => {
    const { orca } = await boot();
    orca.logs.length = 0;
    orca.host.failEditor = true;
    const failed = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0001-readable", artifact: "spec" });
    expect(failed).to.deep.equal({ opened: false, reason: "host" });
    const missing = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0001-readable", artifact: "plan" });
    expect(missing).to.deep.equal({ opened: false, reason: "missing" });
    const invalid = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: `../../${SECRET}`, artifact: "spec" });
    expect(invalid).to.deep.equal({ opened: false, reason: "invalid" });
    const unknownDir = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: `0009-${SECRET}`, artifact: "spec" });
    expect(unknownDir).to.deep.equal({ opened: false, reason: "invalid" });
    const forged = await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0099-forged-by-panel", artifact: "spec" });
    expect(forged).to.deep.equal({ opened: false, reason: "invalid" });
    expectNoLeak(orca.logs);
    expect(orca.logs).to.deep.equal([
      "spec-explorer: open specDirName=0001-readable reason=host artifact=spec",
      "spec-explorer: open specDirName=0001-readable reason=missing artifact=plan",
      "spec-explorer: open reason=invalid artifact=spec",
      "spec-explorer: open reason=invalid artifact=spec",
      "spec-explorer: open reason=invalid artifact=spec", // the forged name is well-formed but unknown: not logged
    ]);
  });

  it("a list(open) of a spec whose tasks carry a secret title and an absolute path logs the same lines as a plain list (0039 T005)", async () => {
    const taskTitle = `${SECRET} ${path.join(root, "specs", "0001-readable", "private")}`;
    fsNode.writeFileSync(
      path.join(root, "specs", "0001-readable", "tasks.md"),
      `### T777 — ${taskTitle}\n\n- **Status:** blocked\n\n### T002 — corpo do texto\n\n- **Status:** pending\n`,
    );
    const { orca, clock } = await boot();
    const baseline = [...orca.logs];
    const plain: SpecsListResponse = await orca.call(SPECS_LIST);
    const withOpen: SpecsListResponse = await orca.call(SPECS_LIST, { open: [{ workspaceId: "a", specDirName: "0001-readable" }] });
    clock.advance(5000);
    await flushMany();
    // The fixture really carried the hostile content to the response (otherwise the test proves nothing).
    const tasks = withOpen.groups[0].specs.find((s) => s.specDirName === "0001-readable")!.tasks;
    expect(tasks?.map((t) => t.id)).to.deep.equal(["T777", "T002"]);
    expect(plain.groups[0].specs.every((s) => s.tasks === undefined)).to.equal(true);
    expect(orca.logs).to.deep.equal(baseline);
    expectNoLeak(orca.logs);
    expect(orca.logs.join("\n")).to.not.contain("T777");
    expect(orca.logs.join("\n")).to.not.contain("private");
  });

  describe("no log storm", () => {
    // Each step also waits for the real-disk reads in flight (`specs.list` does), so a count is final.
    const tick = async (orca: FakeOrca, clock: FakeClock, ms: number) => {
      for (let t = 0; t < ms; t += 1000) {
        clock.advance(1000);
        await flushMany(8);
        await orca.call(SPECS_LIST);
      }
    };
    const count = (orca: FakeOrca, what: string) => orca.logs.filter((l) => l.startsWith(`spec-explorer: ${what}`)).length;

    it("the scan fallback (watcher fails with EMFILE) with a persistent EACCES logs one scan and one error per code", async () => {
      const orca = new FakeOrca();
      orca.host.rows = [row("a", root)];
      const clock = new FakeClock();
      const watcher = new FakeWatcher();
      watcher.failWith = "EMFILE";
      current = await createWorker(orca, { fs: hostileFs(), watcher, clock, dirExists: () => true });
      await orca.call(SPECS_LIST); // subscribes: the fallback scan runs every 2 s
      await flushMany();
      await tick(orca, clock, 12_000); // past the 10 s reopen attempt of the watcher
      expectNoLeak(orca.logs);
      expect(count(orca, "scan"), orca.logs.join("\n")).to.equal(1);
      const errors = orca.logs.filter((l) => l.startsWith("spec-explorer: error"));
      expect(new Set(errors).size, "no line repeated").to.equal(errors.length);
      expect(errors).to.include("spec-explorer: error code=EACCES");
      expect(errors.filter((l) => l.endsWith("code=EMFILE"))).to.have.length(1);
    });

    it("a changed count logs a new scan line; unchanged counts do not", async () => {
      const orca = new FakeOrca();
      orca.host.rows = [row("a", root)];
      const clock = new FakeClock();
      const watcher = new FakeWatcher();
      watcher.failWith = "EMFILE";
      current = await createWorker(orca, { fs: hostileFs(), watcher, clock, dirExists: () => true });
      await orca.call(SPECS_LIST);
      await flushMany();
      await tick(orca, clock, 4000);
      expect(count(orca, "scan")).to.equal(1);
      const extra = path.join(root, "specs", "0004-new");
      fsNode.mkdirSync(extra);
      fsNode.writeFileSync(path.join(extra, "spec.md"), "# Feature specification: x\n\n**Status:** Approved\n**Branch:** feature/x\n");
      await tick(orca, clock, 4000);
            const scans = orca.logs.filter((l) => l.startsWith("spec-explorer: scan"));
      expect(scans).to.deep.equal([
        "spec-explorer: scan worktrees=1 specs=3 failed=2",
        "spec-explorer: scan worktrees=1 specs=4 failed=2",
      ]);
    });

    it("an error logs again after the worktree went back to normal and failed again", async () => {
      const orca = new FakeOrca();
      orca.host.rows = [row("a", root)];
      const clock = new FakeClock();
      const watcher = new FakeWatcher();
      watcher.failWith = "EMFILE";
      let deny = true;
      const real = new NodeFileSystem();
      const fs: FileSystem = {
        findFiles: (f, p) => real.findFiles(f, p),
        exists: (p) => real.exists(p),
        readFileText: async (p) => {
          if (deny && p.includes("0003-denied")) {
            throw Object.assign(new Error(`EACCES: denied '${p}' ${SECRET}`), { code: "EACCES" });
          }
          return real.readFileText(p);
        },
      };
      fsNode.rmSync(path.join(root, "specs", "0002-too-big"), { recursive: true });
      current = await createWorker(orca, { fs, watcher, clock, dirExists: () => true });
      await orca.call(SPECS_LIST);
      await flushMany();
      await tick(orca, clock, 4000);
      const eacces = () => orca.logs.filter((l) => l === "spec-explorer: error code=EACCES").length;
      expect(eacces()).to.equal(1);
      deny = false;
      await tick(orca, clock, 4000);
      expect(eacces()).to.equal(1);
      deny = true;
      await tick(orca, clock, 4000);
      expect(eacces()).to.equal(2);
      expectNoLeak(orca.logs);
    });
  });

  it("a successful open logs nothing", async () => {
    const { orca } = await boot();
    orca.logs.length = 0;
    expect(await orca.call(ARTIFACT_OPEN, { workspaceId: "a", specDirName: "0001-readable", artifact: "spec" })).to.deep.equal({ opened: true });
    expect(orca.logs).to.deep.equal([]);
  });

  it("a scan that times out and an activation that times out log codes only", async () => {
    const orca = new FakeOrca();
    orca.host.rows = [row("a", root)];
    const clock = new FakeClock();
    const hung: FileSystem = {
      findFiles: () => new Promise<string[]>(() => {}),
      readFileText: async () => "",
      exists: async () => false,
    };
    current = await createWorker(orca, { fs: hung, watcher: new FakeWatcher(), clock, dirExists: () => true });
    clock.advance(READ_TIMEOUT_MS);
    await flushMany();
    expect(orca.logs).to.deep.equal(["spec-explorer: error code=read_timeout"]);
    expectNoLeak(orca.logs);
  });

  it("the activation timeout log is fixed: only a code", async () => {
    const orca = new FakeOrca();
    orca.host.call = () => new Promise<never>(() => {});
    const clock = new FakeClock();
    const pending = createWorker(orca, { fs: new NodeFileSystem(), watcher: new FakeWatcher(), clock, dirExists: () => true });
    await flushMany();
    clock.advance(3000);
    current = await pending;
    expect(orca.logs).to.deep.equal(["spec-explorer: start code=start_timeout"]);
  });
});
