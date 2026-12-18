import { expect } from "chai";
import * as path from "node:path";
import { SpecsService } from "../../src/specs/service";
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
