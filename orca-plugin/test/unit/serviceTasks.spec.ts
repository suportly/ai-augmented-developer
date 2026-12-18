import { expect } from "chai";
import * as path from "node:path";
import { SpecsService } from "../../src/specs/service";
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
    const prefix = path.join(folder, "specs") + path.sep;
    return pattern === "specs/*/spec.md"
      ? [...this.files.keys()].filter((p) => p.startsWith(prefix) && p.endsWith("spec.md")).sort()
      : [];
  }
  async readFileText(p: string): Promise<string> {
    const text = this.files.get(p);
    if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return text;
  }
  async exists(p: string): Promise<boolean> {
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
