import { expect } from "chai";
import * as path from "node:path";
import { MAX_RESPONSE_BYTES, MAX_TASKS_BYTES, SpecsService } from "../../src/specs/service";
import { MAX_OPEN_SPECS, MAX_TASKS_PER_SPEC } from "../../src/specs/snapshot";
import type { Clock } from "../../src/specs/watch";
import type { HostPort, WatchHandle, Watcher } from "../../src/specs/ports";
import type { FileSystem } from "../../src/vendor/io/filesystem";

/** Timers that never fire: these tests drive every read by hand. */
const idleClock: Clock = { setTimeout: () => 0, clearTimeout: () => {} };

class FakeWatcher implements Watcher {
  watch(): WatchHandle {
    return { close: () => {} };
  }
}

class FakeHost implements HostPort {
  rows: Array<Record<string, unknown>> = [];
  async call(method: string): Promise<unknown> {
    if (method === "workspace.readContext") return { workspaceId: this.rows[0]?.id };
    if (method === "workspace.list") return { workspaces: this.rows.map((r) => ({ ...r })), truncated: false };
    throw new Error(`unexpected host call ${method}`);
  }
}

function wt(id: string): Record<string, unknown> {
  return { id, kind: "worktree", name: id, projectId: "p1", path: `/w/${id}`, branch: id, hostId: "local" };
}

class FakeFs implements FileSystem {
  files = new Map<string, string>();
  writes = 0;
  reads = 0;
  setSpec(worktree: string, dir: string): void {
    this.files.set(
      path.join(worktree, "specs", dir, "spec.md"),
      `# Feature specification: ${dir}\n\n**Status:** Approved\n**Branch:** feature/x\n`,
    );
  }
  /** `tasks` is a list of [id, status]; the file is replaced as a whole. */
  setTasks(worktree: string, dir: string, tasks: Array<[string, string]>): void {
    const text = tasks.map(([id, status]) => `### ${id} — Task ${id}\n\n- **Status:** ${status}\n`).join("\n");
    this.files.set(path.join(worktree, "specs", dir, "tasks.md"), text);
  }
  removeTasks(worktree: string, dir: string): void {
    this.files.delete(path.join(worktree, "specs", dir, "tasks.md"));
  }
  async findFiles(folder: string, pattern: string): Promise<string[]> {
    this.reads += 1;
    const prefix = path.join(folder, "specs") + path.sep;
    return pattern === "specs/*/spec.md"
      ? [...this.files.keys()].filter((p) => p.startsWith(prefix) && p.endsWith("spec.md")).sort()
      : [];
  }
  async readFileText(p: string): Promise<string> {
    this.reads += 1;
    const text = this.files.get(p);
    if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return text;
  }
  async exists(p: string): Promise<boolean> {
    this.reads += 1;
    return this.files.has(p);
  }
}

/** Worktree "a" with two specs; 0002 has one `in_progress` task. Started and settled. */
async function started() {
  const host = new FakeHost();
  const fs = new FakeFs();
  const events: number[] = [];
  const service = new SpecsService({
    host,
    fs,
    watcher: new FakeWatcher(),
    clock: idleClock,
    dirExists: () => true,
    onChanged: (event) => void events.push(event.rev),
  });
  host.rows = [wt("a")];
  fs.setSpec("/w/a", "0001-closed");
  fs.setTasks("/w/a", "0001-closed", [["T001", "done"]]);
  fs.setSpec("/w/a", "0002-open");
  fs.setTasks("/w/a", "0002-open", [["T001", "in_progress"]]);
  await service.start();
  await service.settled();
  return { fs, service, events };
}

describe("SpecsService: tasks move the rev (0039 T002)", () => {
  it("a status flip that keeps the counters (in_progress -> blocked) moves rev and notifies", async () => {
    const { fs, service, events } = await started();
    const before = service.list();
    const count = events.length;
    fs.setTasks("/w/a", "0002-open", [["T001", "blocked"]]);
    await service.refreshWorktree("a");
    const after = service.list();
    const spec = (r: typeof after) => r.groups[0].specs.find((s) => s.specDirName === "0002-open")!;
    expect(spec(after).tasksDone).to.equal(spec(before).tasksDone);
    expect(spec(after).tasksTotal).to.equal(spec(before).tasksTotal);
    expect(after.rev).to.equal(before.rev + 1);
    expect(events).to.have.length(count + 1);
    expect(events[events.length - 1]).to.equal(after.rev);
  });

  it("a task added at the end moves rev", async () => {
    const { fs, service, events } = await started();
    const rev = service.list().rev;
    const count = events.length;
    fs.setTasks("/w/a", "0002-open", [
      ["T001", "in_progress"],
      ["T002", "pending"],
    ]);
    await service.refreshWorktree("a");
    expect(service.list().rev).to.equal(rev + 1);
    expect(events).to.have.length(count + 1);
  });

  it("deleting tasks.md moves rev", async () => {
    const { fs, service, events } = await started();
    const rev = service.list().rev;
    const count = events.length;
    fs.removeTasks("/w/a", "0002-open");
    await service.refreshWorktree("a");
    expect(service.list().rev).to.equal(rev + 1);
    expect(events).to.have.length(count + 1);
  });

  it("rereading without any change keeps rev and does not notify", async () => {
    const { service, events } = await started();
    const rev = service.list().rev;
    const count = events.length;
    await service.refreshWorktree("a");
    await service.refreshWorktree("a");
    await service.handleHostEvent("workspace.created");
    await service.settled();
    expect(service.list().rev).to.equal(rev);
    expect(events).to.have.length(count);
  });

  it("a change in a spec nobody opened moves rev too", async () => {
    const { fs, service, events } = await started();
    const rev = service.list().rev;
    const count = events.length;
    fs.setTasks("/w/a", "0001-closed", [["T001", "blocked"]]); // done -> blocked
    await service.refreshWorktree("a");
    expect(service.list().rev).to.equal(rev + 1);
    expect(events).to.have.length(count + 1);
  });

  it("a flip with the same counters in a spec nobody opened moves rev", async () => {
    const { fs, service } = await started();
    fs.setTasks("/w/a", "0002-open", [["T001", "pending"]]);
    await service.refreshWorktree("a");
    const rev = service.list().rev;
    fs.setTasks("/w/a", "0002-open", [["T001", "blocked"]]); // pending -> blocked: counters unchanged
    await service.refreshWorktree("a");
    expect(service.list().rev).to.equal(rev + 1);
  });

  it("list() still returns the rows without tasks", async () => {
    const { service } = await started();
    for (const row of service.list().groups[0].specs) expect(row).to.not.have.property("tasks");
  });
});

/** Worktree "a" with `count` specs `0001-s` .. (each with one task) plus a remote worktree "r". */
async function manySpecs(count: number) {
  const host = new FakeHost();
  const fs = new FakeFs();
  const service = new SpecsService({
    host,
    fs,
    watcher: new FakeWatcher(),
    clock: idleClock,
    dirExists: () => true,
  });
  host.rows = [wt("a")];
  const dirs: string[] = [];
  for (let i = 1; i <= count; i++) {
    const dir = `${String(i).padStart(4, "0")}-s`;
    dirs.push(dir);
    fs.setSpec("/w/a", dir);
    fs.setTasks("/w/a", dir, [["T001", "pending"]]);
  }
  await service.start();
  await service.settled();
  return { fs, service, dirs };
}

type Row = ReturnType<SpecsService["list"]>["groups"][number]["specs"][number];
const rowOf = (service: SpecsService, open: unknown, dir: string): Row =>
  service.list(open).groups[0].specs.find((s) => s.specDirName === dir)!;

describe("SpecsService.list(open): tasks on request (0039 T003)", () => {
  it("(a) returns tasks only on the requested rows; the others carry no tasks key", async () => {
    const { service } = await started();
    const res = service.list([{ workspaceId: "a", specDirName: "0002-open" }]);
    const rows = res.groups[0].specs;
    const open = rows.find((r) => r.specDirName === "0002-open")!;
    const closed = rows.find((r) => r.specDirName === "0001-closed")!;
    expect(open.tasks).to.have.length(1);
    expect(open.tasks![0]).to.include({ id: "T001", status: "in_progress" });
    expect(closed).to.not.have.property("tasks");
  });

  it("(b) a request that is not an array behaves as list() and never throws", async () => {
    const { service } = await started();
    const plain = service.list();
    for (const open of [undefined, null, "x", 7, {}, { length: 1, 0: { workspaceId: "a", specDirName: "0002-open" } }]) {
      expect(service.list(open)).to.deep.equal(plain);
    }
    const junk = [null, 1, "a", {}, { workspaceId: 1, specDirName: "x" }, [], () => 0];
    expect(service.list(junk)).to.deep.equal(plain);
    for (const row of service.list(junk).groups[0].specs) expect(row).to.not.have.property("tasks");
  });

  it("(c) only the first 100 entries count", async () => {
    const { service, dirs } = await manySpecs(MAX_OPEN_SPECS + 2);
    const big = (valid: number): unknown[] => {
      const open: unknown[] = new Array(10_000).fill(7);
      open[valid] = { workspaceId: "a", specDirName: dirs[valid] };
      return open;
    };
    expect(MAX_OPEN_SPECS).to.equal(100);
    expect(rowOf(service, big(100), dirs[100])).to.not.have.property("tasks"); // the 101st
    expect(rowOf(service, big(99), dirs[99]).tasks).to.have.length(1); // the 100th
    // 100 distinct valid entries all count; a 101st valid one does not
    const open = dirs.slice(0, 101).map((specDirName) => ({ workspaceId: "a", specDirName }));
    const specs = service.list(open).groups[0].specs;
    expect(specs.filter((r) => r.tasks !== undefined)).to.have.length(100);
  });

  it("(c) a throwing getter, a throwing Proxy and over-long fields are ignored", async () => {
    const { service } = await started();
    const getter = {
      get workspaceId(): string {
        throw new Error("boom");
      },
      specDirName: "0002-open",
    };
    const proxy = new Proxy({}, { get: () => { throw new Error("boom"); }, has: () => { throw new Error("boom"); } });
    const lenGetter = { workspaceId: "a", get specDirName(): string { throw new Error("boom"); } };
    const long = { workspaceId: "a".repeat(2000), specDirName: "0002-open" };
    const longDir = { workspaceId: "a", specDirName: "0002-open" + "x".repeat(2000) };
    const throwingIndex = new Proxy([{ workspaceId: "a", specDirName: "0002-open" }], {
      get(target, key, receiver) {
        if (key === "0") throw new Error("boom");
        return Reflect.get(target, key, receiver);
      },
    });
    const plain = service.list();
    expect(service.list([getter, proxy, lenGetter, long, longDir])).to.deep.equal(plain);
    expect(service.list(throwingIndex)).to.deep.equal(plain);
    const sparse = new Array(50);
    sparse[10] = { workspaceId: "a", specDirName: "0002-open" };
    expect(rowOf(service, sparse, "0002-open").tasks).to.have.length(1);
    // a field of exactly 1024 units is still read (and names nothing: unknown pair)
    expect(service.list([{ workspaceId: "a", specDirName: "y".repeat(1024) }])).to.deep.equal(plain);
  });

  it("(d) a pair that is not among the current rows is ignored", async () => {
    const { service } = await started();
    const plain = service.list();
    expect(service.list([{ workspaceId: "a", specDirName: "9999-nope" }])).to.deep.equal(plain);
    expect(service.list([{ workspaceId: "zz", specDirName: "0002-open" }])).to.deep.equal(plain);
    // duplicates count once and still work
    const dup = { workspaceId: "a", specDirName: "0002-open" };
    expect(rowOf(service, [dup, dup, { ...dup }], "0002-open").tasks).to.have.length(1);
  });

  it("(e) a remote worktree's row comes back without tasks", async () => {
    const { service } = await started();
    const internals = service as unknown as {
      scope: { worktrees: Array<Record<string, unknown>> };
      states: Map<string, { info: Record<string, unknown>; rows: unknown[]; tasks: Map<string, unknown[]> }>;
    };
    const local = internals.states.get("a")!;
    internals.scope.worktrees.push({ id: "r", name: "r", path: "/r", branch: "r", remote: true });
    internals.states.set("r", {
      info: { id: "r", remote: true },
      rows: local.rows,
      tasks: local.tasks,
    });
    const res = service.list([
      { workspaceId: "r", specDirName: "0002-open" },
      { workspaceId: "a", specDirName: "0002-open" },
    ]);
    const remote = res.groups.find((g) => g.workspaceId === "r")!;
    expect(remote.remote).to.equal(true);
    expect(remote.specs.length).to.be.greaterThan(0);
    for (const row of remote.specs) expect(row).to.not.have.property("tasks");
    const localGroup = res.groups.find((g) => g.workspaceId === "a")!;
    expect(localGroup.specs.find((r) => r.specDirName === "0002-open")!.tasks).to.have.length(1);
  });

  it("(f) a spec with 300 tasks returns 200 in file order; tasksTotal stays 300", async () => {
    const { fs, service } = await started();
    const tasks: Array<[string, string]> = [];
    for (let i = 1; i <= 300; i++) tasks.push([`T${String(i).padStart(3, "0")}`, i % 2 ? "done" : "pending"]);
    fs.setTasks("/w/a", "0002-open", tasks);
    await service.refreshWorktree("a");
    expect(MAX_TASKS_PER_SPEC).to.equal(200);
    const row = rowOf(service, [{ workspaceId: "a", specDirName: "0002-open" }], "0002-open");
    expect(row.tasksTotal).to.equal(300);
    expect(row.tasks).to.have.length(200);
    expect(row.tasks![0].id).to.equal("T001");
    expect(row.tasks![199].id).to.equal("T200");
    // the stored state keeps all 300: a later request is not shortened by an earlier one
    expect(rowOf(service, undefined, "0002-open")).to.not.have.property("tasks");
  });

  it("(g) a requested spec without tasks.md gets tasks: [] and tasksTotal 0", async () => {
    const { fs, service } = await started();
    fs.removeTasks("/w/a", "0002-open");
    await service.refreshWorktree("a");
    const row = rowOf(service, [{ workspaceId: "a", specDirName: "0002-open" }], "0002-open");
    expect(row.tasks).to.deep.equal([]);
    expect(row.tasksTotal).to.equal(0);
    expect(row.tasksDone).to.equal(0);
  });

  it("(h) performs no write and no file read", async () => {
    const { fs, service } = await started();
    const reads = fs.reads;
    for (let i = 0; i < 3; i++) service.list([{ workspaceId: "a", specDirName: "0002-open" }]);
    expect(fs.reads).to.equal(reads);
    expect(fs.writes).to.equal(0);
    expect(fs).to.not.have.property("writeFile");
  });

  it("(i) does not move rev and does not leak tasks into later list() calls", async () => {
    const { service, events } = await started();
    const rev = service.list().rev;
    const count = events.length;
    const stored = JSON.stringify(service.list());
    service.list([{ workspaceId: "a", specDirName: "0002-open" }]);
    expect(service.list().rev).to.equal(rev);
    expect(events).to.have.length(count);
    expect(JSON.stringify(service.list())).to.equal(stored);
    for (const row of service.list().groups[0].specs) expect(row).to.not.have.property("tasks");
    await service.refreshWorktree("a");
    expect(service.list().rev).to.equal(rev);
  });
});

/** Serialized size as Orca sees it: UTF-8 bytes of the whole JSON. */
const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), "utf8");

/** A spec whose title is `title` (the parser reads it from the heading). */
function setTitledSpec(fs: FakeFs, dir: string, title: string): void {
  fs.files.set(
    path.join("/w/a", "specs", dir, "spec.md"),
    `# Feature specification: ${title}\n\n**Status:** Approved\n**Branch:** feature/x\n`,
  );
}

/** `count` tasks `T001`.. with a title of `titleLen` characters, as the whole tasks.md. */
function setTitledTasks(fs: FakeFs, dir: string, count: number, titleLen = 60): void {
  const text = Array.from({ length: count }, (_, i) => {
    const id = `T${String(i + 1).padStart(3, "0")}`;
    return `### ${id} — ${"t".repeat(titleLen)}\n\n- **Status:** pending\n`;
  }).join("\n");
  fs.files.set(path.join("/w/a", "specs", dir, "tasks.md"), text);
}

const dirOf = (i: number): string => `${String(i).padStart(4, "0")}-s`;

type Caps = { maxResponseBytes?: number; maxTasksBytes?: number };

function budgetService(fs: FakeFs, caps: Caps = {}): SpecsService {
  const host = new FakeHost();
  host.rows = [wt("a")];
  return new SpecsService({
    host,
    fs,
    watcher: new FakeWatcher(),
    clock: idleClock,
    dirExists: () => true,
    ...caps,
  });
}

async function startedWith(fs: FakeFs, caps: Caps = {}): Promise<SpecsService> {
  const service = budgetService(fs, caps);
  await service.start();
  await service.settled();
  return service;
}

const openOf = (dirs: string[]): Array<{ workspaceId: string; specDirName: string }> =>
  dirs.map((specDirName) => ({ workspaceId: "a", specDirName }));

/** Bytes the tasks add to a response: whole JSON minus the same rows without any tasks key. */
function tasksPart(res: ReturnType<SpecsService["list"]>): number {
  const bare = {
    ...res,
    groups: res.groups.map((g) => ({
      ...g,
      specs: g.specs.map((s) => {
        const { tasks: _t, ...rest } = s;
        return rest;
      }),
    })),
  };
  return bytesOf(res) - bytesOf(bare);
}

/**
 * Worktree "a" with enough specs (long titles) for the rows alone to sit `gap` bytes under the
 * 900 KiB cap (`gap` < 0: over it). The first `withTasks` specs, in list order, get 40 tasks.
 */
async function nearlyFull(gap: number, withTasks: number) {
  const fs = new FakeFs();
  const title = "x".repeat(150);
  const total = (n: number): void => {
    for (let i = 1; i <= n; i++) setTitledSpec(fs, dirOf(i), title);
  };
  total(1000);
  const service = await startedWith(fs);
  const rowBytes = (bytesOf(service.list()) - bytesOf({ ...service.list(), groups: [{ ...service.list().groups[0], specs: [] }] })) / 1000;
  const empty = bytesOf({ ...service.list(), groups: [{ ...service.list().groups[0], specs: [] }] });
  const n = Math.floor((MAX_RESPONSE_BYTES - gap - 700 - empty) / rowBytes);
  total(n);
  await service.refreshWorktree("a");
  const dirs = service.list().groups[0].specs.map((r) => r.specDirName);
  for (const dir of dirs.slice(0, withTasks)) setTitledTasks(fs, dir, 40);
  await service.refreshWorktree("a");
  // pad titles of the last rows (up to the 200-char cut) until the rows sit `gap` bytes under the cap
  let left = MAX_RESPONSE_BYTES - gap - bytesOf(service.list());
  for (let i = dirs.length - 1; i >= 0 && left > 0; i--) {
    const pad = Math.min(50, left);
    setTitledSpec(fs, dirs[i], title + "y".repeat(pad));
    left -= pad;
  }
  await service.refreshWorktree("a");
  return { fs, service, dirs };
}

describe("SpecsService.list(open): byte budget for tasks (0039 T004)", () => {
  it("exports the 256 KiB tasks ceiling", () => {
    expect(MAX_TASKS_BYTES).to.equal(256 * 1024);
  });

  it("(a) 100 open specs x 40 tasks: the tasks part is <= 256 KiB and the whole answer fits the cap", async () => {
    const fs = new FakeFs();
    for (let i = 1; i <= 100; i++) {
      setTitledSpec(fs, dirOf(i), `s${i}`);
      setTitledTasks(fs, dirOf(i), 40, 60);
    }
    const service = await startedWith(fs);
    const dirs = service.list().groups[0].specs.map((r) => r.specDirName);
    // untrimmed, the tasks alone would not fit: the test is about the cut
    expect(40 * 100 * 90).to.be.greaterThan(MAX_TASKS_BYTES);
    const res = service.list(openOf(dirs));
    expect(bytesOf(res)).to.be.at.most(MAX_RESPONSE_BYTES);
    expect(tasksPart(res)).to.be.at.most(MAX_TASKS_BYTES);
    expect(res.truncated).to.equal(false);
    expect(res.groups[0].specs).to.have.length(100);
    const kept = res.groups[0].specs.reduce((n, r) => n + (r.tasks?.length ?? 0), 0);
    expect(kept).to.be.greaterThan(0);
    expect(kept).to.be.lessThan(4000);
    for (const row of res.groups[0].specs) expect(row.tasksTotal).to.equal(40);
  });

  it("(b) rows just under the cap: the tasks go to zero and no spec is cut because of them", async () => {
    const { service, dirs } = await nearlyFull(400, 20);
    const plain = service.list();
    expect(plain.truncated).to.equal(false);
    expect(bytesOf(plain)).to.be.within(MAX_RESPONSE_BYTES - 500, MAX_RESPONSE_BYTES);
    const open = dirs.slice(0, 20);
    const res = service.list(openOf(open));
    expect(res.truncated).to.equal(false);
    expect(res.groups[0].specs).to.have.length(plain.groups[0].specs.length);
    expect(bytesOf(res)).to.be.at.most(MAX_RESPONSE_BYTES);
    for (const row of res.groups[0].specs) {
      if (open.includes(row.specDirName)) {
        expect(row.tasks).to.deep.equal([]);
        expect(row.tasksTotal).to.equal(40);
      } else {
        expect(row).to.not.have.property("tasks");
      }
    }
  });

  it("(c) the cut is equal among the open specs and keeps the head of each list", async () => {
    const fs = new FakeFs();
    const sizes: Record<string, number> = { "0003-s": 200, "0002-s": 100, "0001-s": 5 };
    for (const [dir, n] of Object.entries(sizes)) {
      setTitledSpec(fs, dir, dir);
      setTitledTasks(fs, dir, n, 20);
    }
    const service = await startedWith(fs, { maxTasksBytes: 6000 });
    const dirs = Object.keys(sizes);
    const res = service.list(openOf(dirs));
    const by = (dir: string) => res.groups[0].specs.find((r) => r.specDirName === dir)!;
    const k = by("0003-s").tasks!.length;
    expect(k).to.be.within(6, 99);
    expect(by("0002-s").tasks).to.have.length(k);
    expect(by("0001-s").tasks).to.have.length(5); // fewer than k: keeps all
    for (const dir of dirs) {
      const ids = by(dir).tasks!.map((t) => t.id);
      expect(ids).to.deep.equal(ids.map((_, i) => `T${String(i + 1).padStart(3, "0")}`)); // the head, in order
      expect(by(dir).tasksTotal).to.equal(sizes[dir]);
    }
    // the largest k that fits: the part is close below the budget, never above it
    expect(tasksPart(res)).to.be.within(6000 - 150, 6000);
  });

  it("(c) a budget below the shortest list cuts every spec to the same k", async () => {
    const fs = new FakeFs();
    for (const [dir, n] of [["0003-s", 200], ["0002-s", 100], ["0001-s", 5]] as const) {
      setTitledSpec(fs, dir, dir);
      setTitledTasks(fs, dir, n, 20);
    }
    const service = await startedWith(fs, { maxTasksBytes: 400 });
    const res = service.list(openOf(["0003-s", "0002-s", "0001-s"]));
    const lens = res.groups[0].specs.map((r) => r.tasks!.length);
    expect(lens[0]).to.be.lessThan(5);
    expect(new Set(lens).size).to.equal(1);
    expect(tasksPart(res)).to.be.at.most(400);
  });

  it("(d) the tasks wrapper and the commas count against the cap", async () => {
    const fs = new FakeFs();
    const dirs = [1, 2, 3, 4, 5].map(dirOf);
    for (const dir of dirs) {
      setTitledSpec(fs, dir, dir);
      setTitledTasks(fs, dir, 10, 30);
    }
    const probe = await startedWith(fs);
    const baseBytes = bytesOf(probe.list());
    const full = probe.list(openOf(dirs));
    const sum = full.groups[0].specs.reduce((n, r) => n + bytesOf(r.tasks), 0);
    const wrapper = bytesOf(full) - baseBytes - sum;
    expect(wrapper).to.be.within(1, 1023);
    // a cap that fits the task JSONs alone but not their `"tasks":[…]` wrappers
    const cap = baseBytes + sum + Math.floor(wrapper / 2);
    const service = await startedWith(fs, { maxResponseBytes: cap });
    expect(bytesOf(service.list())).to.be.at.most(cap);
    const res = service.list(openOf(dirs));
    expect(bytesOf(res)).to.be.at.most(cap);
    expect(res.truncated).to.equal(false);
    expect(res.groups[0].specs).to.have.length(5);
    const lens = res.groups[0].specs.map((r) => r.tasks!.length);
    expect(new Set(lens).size).to.equal(1);
    expect(lens[0]).to.be.within(1, 9);
  });

  it("(e) capResponse is the last step: rows over the cap are cut as in 0037, and what survives carries no task", async () => {
    const { service, dirs } = await nearlyFull(-3000, 20);
    const plain = service.list();
    expect(plain.truncated).to.equal(true);
    const open = dirs.slice(0, 20).concat(dirs.slice(-3)); // the head, and rows that get cut away
    const res = service.list(openOf(open));
    expect(res.truncated).to.equal(true);
    expect(bytesOf(res)).to.be.at.most(MAX_RESPONSE_BYTES);
    const rows = res.groups[0].specs;
    expect(rows.length).to.be.lessThan(dirs.length);
    expect(rows.length).to.equal(plain.groups[0].specs.length); // the tasks never cost a spec
    expect(res.truncated).to.equal(plain.truncated);
    for (const row of rows) {
      // never a task; `[]` when the empty wrapper costs no spec, no key (the 0037 answer) when it would
      if (open.includes(row.specDirName) && row.tasks !== undefined) expect(row.tasks).to.deep.equal([]);
      else if (!open.includes(row.specDirName)) expect(row).to.not.have.property("tasks");
    }
    if (rows.some((r) => r.tasks === undefined && open.includes(r.specDirName))) {
      expect(res).to.deep.equal(plain); // the fallback is byte for byte the 0037 answer
    }
  });

  it("(f) a requested spec trimmed to zero keeps tasks: [] (never absent)", async () => {
    const fs = new FakeFs();
    setTitledSpec(fs, "0001-s", "one");
    setTitledTasks(fs, "0001-s", 30);
    const service = await startedWith(fs, { maxTasksBytes: 0 });
    const row = service.list(openOf(["0001-s"])).groups[0].specs[0];
    expect(row).to.have.property("tasks");
    expect(row.tasks).to.deep.equal([]);
    expect(row.tasksTotal).to.equal(30);
  });

  it("when even the empty wrappers would push a fitting base over the cap, no spec is cut: the rows go without tasks", async () => {
    const fs = new FakeFs();
    const dirs = [1, 2, 3].map(dirOf);
    for (const dir of dirs) {
      setTitledSpec(fs, dir, dir);
      setTitledTasks(fs, dir, 4);
    }
    const baseBytes = bytesOf((await startedWith(fs)).list());
    const service = await startedWith(fs, { maxResponseBytes: baseBytes + 5 });
    const res = service.list(openOf(dirs));
    expect(res.truncated).to.equal(false);
    expect(res.groups[0].specs).to.have.length(3);
    for (const row of res.groups[0].specs) expect(row).to.not.have.property("tasks");
    expect(bytesOf(res)).to.be.at.most(baseBytes + 5);
  });

  it("sweep: around the cap, requesting tasks never costs a spec (same rows and truncated as without open)", async () => {
    const fs = new FakeFs();
    const dirs = Array.from({ length: 60 }, (_, i) => dirOf(i + 1));
    for (const dir of dirs) {
      setTitledSpec(fs, dir, `title of ${dir}`);
      setTitledTasks(fs, dir, 5, 20);
    }
    const baseBytes = bytesOf((await startedWith(fs)).list());
    let cuts = 0;
    let withKey = 0;
    let withoutKey = 0;
    for (let cap = baseBytes - 1500; cap <= baseBytes + 900; cap += 23) {
      const service = await startedWith(fs, { maxResponseBytes: cap });
      const plain = service.list();
      const res = service.list(openOf(dirs));
      const count = (r: typeof plain): number => r.groups.reduce((n, g) => n + g.specs.length, 0);
      expect(count(res), `cap ${cap - baseBytes}`).to.equal(count(plain));
      expect(res.truncated, `cap ${cap - baseBytes}`).to.equal(plain.truncated);
      expect(bytesOf(res), `cap ${cap - baseBytes}`).to.be.at.most(Math.max(cap, bytesOf(plain)));
      if (plain.truncated) cuts += 1;
      for (const row of res.groups[0].specs) {
        if (row.tasks === undefined) withoutKey += 1;
        else withKey += 1;
      }
    }
    // the sweep really crosses the edge: capped answers and answers that fit; rows with and without the key
    expect(cuts).to.be.greaterThan(10);
    expect(withKey).to.be.greaterThan(0);
    expect(withoutKey).to.be.greaterThan(0);
  });

  it("the exact limit: a budget equal to the tasks part keeps everything; one byte less cuts to a smaller k", async () => {
    const fs = new FakeFs();
    const dirs = [1, 2, 3].map(dirOf);
    for (const dir of dirs) {
      setTitledSpec(fs, dir, dir);
      setTitledTasks(fs, dir, 10, 25);
    }
    const full = (await startedWith(fs)).list(openOf(dirs));
    const part = tasksPart(full);
    expect(full.groups[0].specs.every((r) => r.tasks!.length === 10)).to.equal(true);
    const exact = (await startedWith(fs, { maxTasksBytes: part })).list(openOf(dirs));
    expect(exact.groups[0].specs.map((r) => r.tasks!.length)).to.deep.equal([10, 10, 10]);
    const less = (await startedWith(fs, { maxTasksBytes: part - 1 })).list(openOf(dirs));
    const lens = less.groups[0].specs.map((r) => r.tasks!.length);
    expect(new Set(lens).size).to.equal(1);
    expect(lens[0]).to.be.lessThan(10);
    expect(tasksPart(less)).to.be.at.most(part - 1);
  });

  it("nothing requested: no tasks anywhere and the answer is the 0037 one", async () => {
    const { service } = await nearlyFull(400, 5);
    const res = service.list();
    expect(res.truncated).to.equal(false);
    for (const row of res.groups[0].specs) expect(row).to.not.have.property("tasks");
  });
});
