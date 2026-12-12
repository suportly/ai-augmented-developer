import { expect } from "chai";
import * as path from "node:path";
import {
  HOST_TIMEOUT_MS,
  SYNC_RETRY_MS,
  SpecsService,
} from "../../src/specs/service";
import { MAX_BRANCH_CHARS, MAX_NAME_CHARS } from "../../src/specs/snapshot";
import type { Clock } from "../../src/specs/watch";
import type { HostPort, WatchHandle, WatchOptions, Watcher } from "../../src/specs/ports";
import type { FileSystem } from "../../src/vendor/io/filesystem";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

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
  calls: string[] = [];
  closed: string[] = [];
  watch(dir: string, _onEvent: () => void, _onError?: (e: Error) => void, _o?: WatchOptions): WatchHandle {
    this.calls.push(dir);
    return { close: () => void this.closed.push(dir) };
  }
}

function row(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, kind: "worktree", name: id, projectId: "p1", path: `/w/${id}`, branch: id, hostId: "local", ...over };
}

/** Host whose answers are read from mutable fields at call time; a `workspace.list` can be held. */
class FakeHost implements HostPort {
  rows: Array<Record<string, unknown>> = [];
  focusId: string | undefined = "a";
  listTruncated = false;
  calls: string[] = [];
  failWith: Error | undefined;
  private gates: Array<Promise<void>> = [];

  /** The next `workspace.list` is delivered only on release (never, if the test never releases). */
  holdNextList(): () => void {
    let release!: () => void;
    this.gates.push(new Promise<void>((resolve) => (release = resolve)));
    return release;
  }
  count(method: string): number {
    return this.calls.filter((c) => c === method).length;
  }
  async call(method: string): Promise<unknown> {
    this.calls.push(method);
    if (this.failWith) throw this.failWith;
    if (method === "workspace.readContext") return { workspaceId: this.focusId };
    if (method === "workspace.list") {
      const answer = { workspaces: this.rows.map((r) => ({ ...r })), truncated: this.listTruncated };
      const gate = this.gates.shift();
      if (gate) await gate;
      return answer;
    }
    throw new Error(`unexpected host call ${method}`);
  }
}

function specText(title: string, branch: string): string {
  return `# Feature specification: ${title}\n\n**Status:** Approved\n**Branch:** ${branch}\n`;
}

/** In-memory FileSystem that counts every touch. */
class FakeFs implements FileSystem {
  files = new Map<string, string>();
  touches = 0;
  addSpec(worktreePath: string, dir: string, title = dir, branch = "feature/x"): void {
    this.files.set(path.join(worktreePath, "specs", dir, "spec.md"), specText(title, branch));
  }
  async findFiles(folder: string, pattern: string): Promise<string[]> {
    this.touches++;
    const prefix = path.join(folder, "specs") + path.sep;
    return pattern === "specs/*/spec.md"
      ? [...this.files.keys()].filter((p) => p.startsWith(prefix) && p.endsWith("spec.md")).sort()
      : [];
  }
  async readFileText(p: string): Promise<string> {
    this.touches++;
    const text = this.files.get(p);
    if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return text;
  }
  async exists(p: string): Promise<boolean> {
    this.touches++;
    return this.files.has(p);
  }
}

function setup() {
  const host = new FakeHost();
  const fs = new FakeFs();
  const watcher = new FakeWatcher();
  const clock = new FakeClock();
  const service = new SpecsService({ host, fs, watcher, clock, dirExists: () => true });
  return { host, fs, watcher, clock, service };
}

const specsDir = (id: string) => path.join(`/w/${id}`, "specs");
const ids = (service: SpecsService) => service.list().groups.map((g) => g.workspaceId);

describe("SpecsService: focus and project changes (T020)", () => {
  it("workspace.changed to a workspace of another project swaps the groups and closes the old watchers", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b"), row("x", { projectId: "p2" }), row("y", { projectId: "p2" })];
    fs.addSpec("/w/a", "0001-old");
    fs.addSpec("/w/x", "0002-new");
    await service.start();
    await service.settled();
    expect(ids(service)).to.deep.equal(["a", "b"]);
    host.focusId = "x";
    await service.handleHostEvent("workspace.changed", { anything: 1 });
    await service.settled();
    const { groups } = service.list();
    expect(groups.map((g) => g.workspaceId)).to.deep.equal(["x", "y"]);
    expect(groups.map((g) => g.current)).to.deep.equal([true, false]);
    expect(groups[0].specs.map((s) => s.specDirName)).to.deep.equal(["0002-new"]);
    expect(watcher.closed).to.have.members([specsDir("a"), specsDir("b")]);
    expect(watcher.calls).to.include.members([specsDir("x"), specsDir("y")]);
  });

  it("workspace.changed to another worktree of the same project keeps groups and order and reads no disk", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a", { branch: "feature/x" }), row("b", { branch: "feature/y" }), row("c")];
    fs.addSpec("/w/a", "0001-first", "First", "feature/x");
    fs.addSpec("/w/b", "0002-second", "Second", "feature/y");
    await service.start();
    await service.settled();
    const before = service.list();
    expect(before.groups.map((g) => g.current)).to.deep.equal([true, false, false]);
    expect(before.groups[0].specs[0].current).to.equal(true);
    expect(before.groups[1].specs[0].current).to.equal(undefined);
    const touches = fs.touches;
    const watched = watcher.calls.length;
    host.focusId = "b";
    await service.handleHostEvent("workspace.changed");
    await service.settled();
    const after = service.list();
    expect(fs.touches).to.equal(touches);
    expect(watcher.calls).to.have.length(watched);
    expect(watcher.closed).to.deep.equal([]);
    expect(after.groups.map((g) => g.workspaceId)).to.deep.equal(["a", "b", "c"]);
    expect(after.groups.map((g) => g.current)).to.deep.equal([false, true, false]);
    expect(after.groups[0].specs[0].current).to.equal(undefined);
    expect(after.groups[1].specs[0].current).to.equal(true);
    // only the current marks differ
    const strip = (r: typeof before) =>
      JSON.stringify(r.groups.map((g) => ({ ...g, current: undefined, specs: g.specs.map((s) => ({ ...s, current: undefined })) })));
    expect(strip(after)).to.equal(strip(before));
  });

  it("an unresolvable focus after workspace.changed keeps the state and watchers", async () => {
    const { host, watcher, service } = setup();
    host.rows = [row("a"), row("b")];
    await service.start();
    await service.settled();
    host.focusId = undefined;
    await service.handleHostEvent("workspace.changed");
    expect(ids(service)).to.deep.equal(["a", "b"]);
    host.focusId = "a";
    host.failWith = new Error("host down");
    await service.handleHostEvent("workspace.changed");
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(service.list().groups[0].current).to.equal(true);
    expect(watcher.closed).to.deep.equal([]);
  });

  it("a created event for the new project works right after the switch", async () => {
    const { host, service } = setup();
    host.rows = [row("a"), row("x", { projectId: "p2" })];
    await service.start();
    await service.settled();
    host.focusId = "x";
    await service.handleHostEvent("workspace.changed");
    host.rows.push(row("y", { projectId: "p2" }));
    await service.handleHostEvent("workspace.created");
    expect(ids(service)).to.deep.equal(["x", "y"]);
  });
});

describe("SpecsService: prune of removed worktrees without a resolvable focus (T020 note 1)", () => {
  async function started() {
    const ctx = setup();
    ctx.host.rows = [row("a"), row("b"), row("x", { projectId: "p2" })];
    await ctx.service.start();
    await ctx.service.settled();
    return ctx;
  }

  it("removed of a worktree while the focus is already on another project drops its group and watcher", async () => {
    const { host, watcher, service } = await started();
    host.focusId = "x"; // the focus moved; workspace.changed was not delivered (yet)
    host.rows = [row("a"), row("x", { projectId: "p2" })]; // b is gone
    expect(service.pathOf("b")).to.equal("/w/b");
    await service.handleHostEvent("workspace.removed");
    expect(ids(service)).to.deep.equal(["a"]);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
    expect(service.pathOf("b")).to.equal(undefined); // the state is gone, not just the group
  });

  it("a pruned id that comes back is read and watched again", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0001-back");
    await service.start();
    await service.settled();
    host.focusId = undefined;
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed");
    expect(ids(service)).to.deep.equal(["a"]);
    host.focusId = "a";
    host.rows = [row("a"), row("b")];
    await service.handleHostEvent("workspace.created");
    await service.settled();
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(service.list().groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0001-back"]);
    expect(watcher.calls.filter((d) => d === specsDir("b"))).to.have.length(2);
    expect(service.pathOf("b")).to.equal("/w/b");
  });

  it("removed while nothing is focused drops the group and watcher", async () => {
    const { host, watcher, service } = await started();
    host.focusId = undefined;
    host.rows = [row("a"), row("x", { projectId: "p2" })];
    await service.handleHostEvent("workspace.removed");
    expect(ids(service)).to.deep.equal(["a"]);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
  });

  it("prunes when the focus resolves to nothing known (stale focus id)", async () => {
    const { host, watcher, service } = await started();
    host.focusId = "gone";
    host.rows = [row("a"), row("x", { projectId: "p2" })];
    await service.handleHostEvent("workspace.removed");
    expect(ids(service)).to.deep.equal(["a"]);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
  });

  it("a truncated list never prunes", async () => {
    const { host, watcher, service } = await started();
    host.focusId = undefined;
    host.listTruncated = true;
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed");
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(watcher.closed).to.deep.equal([]);
  });

  it("a failing host never prunes", async () => {
    const { host, watcher, service } = await started();
    host.failWith = new Error("host down");
    await service.handleHostEvent("workspace.removed");
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(watcher.closed).to.deep.equal([]);
  });

  it("keeps a worktree that is still listed under another project while the focus is elsewhere", async () => {
    const { host, watcher, service } = await started();
    host.focusId = "x";
    await service.handleHostEvent("workspace.created");
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(watcher.closed).to.deep.equal([]);
  });
});

describe("SpecsService: a stable id whose path or host changes (T020 note 2)", () => {
  it("rebinds a moved worktree: closes the old watcher, watches the new path and rereads there", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0001-old");
    fs.addSpec("/moved/b", "0009-moved");
    await service.start();
    await service.settled();
    expect(service.list().groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0001-old"]);
    host.rows = [row("a"), row("b", { path: "/moved/b" })];
    await service.handleHostEvent("workspace.created");
    await service.settled();
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
    expect(watcher.calls).to.include(path.join("/moved/b", "specs"));
    expect(service.list().groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0009-moved"]);
    expect(service.pathOf("b")).to.equal("/moved/b");
  });

  it("an unchanged path is left alone (no unwatch, no reread)", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    const touches = fs.touches;
    await service.handleHostEvent("workspace.created");
    await service.settled();
    expect(watcher.closed).to.deep.equal([]);
    expect(fs.touches).to.equal(touches);
  });

  it("a worktree that becomes remote is unwatched and listed without specs", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0001-old");
    await service.start();
    await service.settled();
    host.rows = [row("a"), row("b", { hostId: "ssh:box" })];
    await service.handleHostEvent("workspace.created");
    await service.settled();
    const group = service.list().groups[1];
    expect(group).to.include({ workspaceId: "b", remote: true });
    expect(group.specs).to.deep.equal([]);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
    expect(service.pathOf("b")).to.equal(undefined);
  });
});

describe("SpecsService: group name and branch are capped (T020 note 3)", () => {
  it("cuts a long name and branch, never inside a surrogate pair", async () => {
    const { host, service } = setup();
    const branch = "a".repeat(MAX_BRANCH_CHARS - 2) + "\u{1F600}" + "b".repeat(50);
    const name = "n".repeat(MAX_NAME_CHARS * 3);
    host.rows = [row("a", { name, branch })];
    await service.start();
    await service.settled();
    const group = service.list().groups[0];
    expect(group.name.length).to.equal(MAX_NAME_CHARS);
    expect(group.name.endsWith("…")).to.equal(true);
    expect(group.branch.length).to.be.at.most(MAX_BRANCH_CHARS);
    expect(group.branch.endsWith("…")).to.equal(true);
    expect(group.branch).to.not.match(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(group.branch.slice(0, -1)).to.equal("a".repeat(MAX_BRANCH_CHARS - 2));
  });

  it("cuts an over-long branch after dropping refs/heads/, so the current feature still matches", async () => {
    const { host, fs, service } = setup();
    const bare = "a".repeat(MAX_BRANCH_CHARS + 39); // 239 chars; 250 with the prefix
    host.rows = [row("a", { branch: `refs/heads/${bare}` })];
    fs.addSpec("/w/a", "0001-long", "Long", bare);
    await service.start();
    await service.settled();
    const group = service.list().groups[0];
    expect(group.branch).to.equal(group.specs[0].branch);
    expect(group.branch.length).to.equal(MAX_BRANCH_CHARS);
    expect(group.branch.startsWith("refs/")).to.equal(false);
    expect(group.specs[0].current).to.equal(true);
  });

  it("leaves short values and a missing branch alone", async () => {
    const { host, service } = setup();
    host.rows = [row("a", { name: "short", branch: undefined })];
    await service.start();
    await service.settled();
    expect(service.list().groups[0]).to.include({ name: "short", branch: "" });
  });
});

describe("SpecsService: a sync that times out is retried once (T020 note 5)", () => {
  it("retries after SYNC_RETRY_MS and shows the groups the lost event would have shown", async () => {
    const { host, clock, service } = setup();
    host.rows = [row("a")];
    host.holdNextList(); // never released: the first sync hits HOST_TIMEOUT_MS
    const started = service.start();
    await flush();
    clock.advance(HOST_TIMEOUT_MS);
    await started;
    expect(ids(service)).to.deep.equal([]);
    expect(host.count("workspace.list")).to.equal(1);
    clock.advance(SYNC_RETRY_MS - 1);
    await flush();
    expect(host.count("workspace.list")).to.equal(1);
    clock.advance(1);
    await service.settled();
    expect(host.count("workspace.list")).to.equal(2);
    expect(ids(service)).to.deep.equal(["a"]);
  });

  it("retries only once: a second timeout is given up on", async () => {
    const { host, clock, service } = setup();
    host.rows = [row("a")];
    host.holdNextList();
    host.holdNextList();
    const started = service.start();
    await flush();
    clock.advance(HOST_TIMEOUT_MS);
    await started;
    clock.advance(SYNC_RETRY_MS);
    await flush();
    clock.advance(HOST_TIMEOUT_MS);
    await service.settled();
    clock.advance(SYNC_RETRY_MS * 10);
    await service.settled();
    expect(host.count("workspace.list")).to.equal(2);
    expect(ids(service)).to.deep.equal([]);
  });

  it("a retry keeps the permission of the event that timed out (workspace.changed may switch project)", async () => {
    const { host, clock, service } = setup();
    host.rows = [row("a"), row("x", { projectId: "p2" })];
    await service.start();
    await service.settled();
    host.focusId = "x";
    host.holdNextList();
    const changed = service.handleHostEvent("workspace.changed");
    await flush();
    clock.advance(HOST_TIMEOUT_MS);
    await changed;
    clock.advance(SYNC_RETRY_MS);
    await service.settled();
    expect(ids(service)).to.deep.equal(["x"]);
  });

  it("does not retry after dispose", async () => {
    const { host, clock, service } = setup();
    host.rows = [row("a")];
    host.holdNextList();
    const started = service.start();
    await flush();
    clock.advance(HOST_TIMEOUT_MS);
    await started;
    service.dispose();
    clock.advance(SYNC_RETRY_MS * 2);
    await flush();
    expect(host.count("workspace.list")).to.equal(1);
    expect(clock.pending()).to.equal(0);
  });
});
