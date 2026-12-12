import { expect } from "chai";
import * as fsNode from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  DIR_EXISTS_TIMEOUT_MS,
  HOST_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  READ_TIMEOUT_MS,
  SpecsService,
  nodeDirExists,
  withTimeout,
} from "../../src/specs/service";
import { DEBOUNCE_MS, SCAN_INTERVAL_MS, WatchCoordinator } from "../../src/specs/watch";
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
  active = new Map<string, () => void>();
  throwing = false;
  calls: Array<{ dir: string; recursive: boolean | undefined }> = [];
  closed: string[] = [];
  watch(dir: string, onEvent: () => void, _onError?: (e: Error) => void, options?: WatchOptions): WatchHandle {
    this.calls.push({ dir, recursive: options?.recursive });
    if (this.throwing) throw new Error("watch unavailable");
    this.active.set(dir, onEvent);
    return { close: () => void this.closed.push(dir) };
  }
  emit(dir: string): void {
    this.active.get(dir)!();
  }
  dirs(): string[] {
    return this.calls.map((c) => c.dir);
  }
}

function row(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: "worktree",
    name: id,
    projectId: "p1",
    path: `/w/${id}`,
    branch: id,
    hostId: "local",
    ...over,
  };
}

/** Host whose answers are read from mutable fields at call time; `workspace.list` can be held. */
class FakeHost implements HostPort {
  rows: Array<Record<string, unknown>> = [];
  focusId: string | undefined = "a";
  listTruncated = false;
  calls: string[] = [];
  failWith: Error | undefined;
  private gates: Array<() => void> = [];
  private pendingGates: Array<Promise<void>> = [];

  /** The next `workspace.list` answer (captured at call time) is delivered only on release. */
  holdNextList(): () => void {
    let release!: () => void;
    this.pendingGates.push(new Promise<void>((resolve) => (release = resolve)));
    this.gates.push(release);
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
      const gate = this.pendingGates.shift();
      if (gate) await gate;
      return answer;
    }
    throw new Error(`unexpected host call ${method}`);
  }
}

function specText(title: string, branch = "feature/x"): string {
  return `# Feature specification: ${title}\n\n**Status:** Approved\n**Branch:** ${branch}\n`;
}

/** In-memory FileSystem; `findFiles` computes its answer at call time and can be held. */
class FakeFs implements FileSystem {
  files = new Map<string, string>();
  findCalls: string[] = [];
  malformed = false;
  private gates: Array<Promise<void>> = [];

  addSpec(worktreePath: string, dir: string, title = dir, branch = "feature/x"): void {
    this.files.set(path.join(worktreePath, "specs", dir, "spec.md"), specText(title, branch));
  }
  /** The next `findFiles` answer (captured at call time) is delivered only on release. */
  holdNextFind(): () => void {
    let release!: () => void;
    this.gates.push(new Promise<void>((resolve) => (release = resolve)));
    return release;
  }
  async findFiles(folder: string, pattern: string): Promise<string[]> {
    this.findCalls.push(folder);
    if (this.malformed) return null as unknown as string[];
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
    const text = this.files.get(p);
    if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return text;
  }
  async exists(p: string): Promise<boolean> {
    return this.files.has(p);
  }
}

function setup(opts: { dirExists?: (p: string) => boolean | Promise<boolean> } = {}) {
  const host = new FakeHost();
  const fs = new FakeFs();
  const watcher = new FakeWatcher();
  const clock = new FakeClock();
  const service = new SpecsService({
    host,
    fs,
    watcher,
    clock,
    dirExists: opts.dirExists ?? (() => true),
  });
  return { host, fs, watcher, clock, service };
}

const specsDir = (id: string) => path.join(`/w/${id}`, "specs");
const ids = (service: SpecsService) => service.list().groups.map((g) => g.workspaceId);

describe("SpecsService: worktrees created and removed (T019)", () => {
  it("start() lists the worktrees of the focused project and watches the local ones", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b"), row("x", { projectId: "p2" })];
    fs.addSpec("/w/a", "0001-first");
    fs.addSpec("/w/b", "0002-second");
    await service.start();
    await service.settled();
    const { groups, rev, truncated } = service.list();
    expect(rev).to.be.greaterThan(0); // T021: the scope and the rows each changed the snapshot
    expect(truncated).to.equal(false);
    expect(groups.map((g) => g.workspaceId)).to.deep.equal(["a", "b"]);
    expect(groups[0]).to.include({ name: "a", branch: "a", current: true, remote: false });
    expect(groups[0].specs.map((s) => s.specDirName)).to.deep.equal(["0001-first"]);
    expect(groups[1].current).to.equal(false);
    expect(groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0002-second"]);
    expect(watcher.dirs()).to.have.members([specsDir("a"), specsDir("b")]);
    expect(JSON.stringify(groups)).to.not.contain("/w/");
  });

  it("marks the spec of the current feature (markCurrent is applied)", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a", { branch: "feature/x" })];
    fs.addSpec("/w/a", "0001-first", "First", "feature/x");
    fs.addSpec("/w/a", "0002-other", "Other", "feature/y");
    await service.start();
    await service.settled();
    const specs = service.list().groups[0].specs;
    expect(specs.map((s) => [s.specDirName, s.current])).to.deep.equal([
      ["0002-other", undefined],
      ["0001-first", true],
    ]);
  });

  it("workspace.created of a worktree of the focused project shows its group and starts a watcher", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0007-new");
    await service.handleHostEvent("workspace.created", { workspaceListId: "whatever" });
    await service.settled();
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(service.list().groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0007-new"]);
    expect(watcher.dirs().filter((d) => d === specsDir("b"))).to.have.length(1);
  });

  it("workspace.removed drops the group and closes its watcher, keeping the others", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0007-new");
    await service.start();
    await service.settled();
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed", { workspaceListId: "b" });
    expect(ids(service)).to.deep.equal(["a"]);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
  });

  it("an event about a worktree of another project changes nothing and watches nothing", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    const before = JSON.stringify(service.list());
    const watched = watcher.calls.length;
    const reads = fs.findCalls.length;
    host.rows = [row("a"), row("x", { projectId: "p2" })];
    await service.handleHostEvent("workspace.created", { workspaceListId: "x" });
    expect(JSON.stringify(service.list())).to.equal(before);
    expect(watcher.calls).to.have.length(watched);
    expect(fs.findCalls).to.have.length(reads);
  });

  it("an event that arrives with the focus already on another project does not swap the groups", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("x", { projectId: "p2" })];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    const before = JSON.stringify(service.list());
    const watched = watcher.calls.length;
    host.focusId = "x"; // the focus moved: workspace.changed (T020) owns that switch
    host.rows.push(row("y", { projectId: "p2" }));
    await service.handleHostEvent("workspace.created");
    expect(JSON.stringify(service.list())).to.equal(before);
    expect(watcher.calls).to.have.length(watched);
    expect(watcher.closed).to.deep.equal([]);
  });

  it("a remote worktree is listed with remote: true and no specs, never read or watched", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("r", { hostId: "ssh:box", path: "/srv/r" })];
    fs.addSpec("/srv/r", "0001-hidden");
    await service.start();
    await service.settled();
    const groups = service.list().groups;
    expect(groups[1]).to.include({ workspaceId: "r", remote: true });
    expect(groups[1].specs).to.deep.equal([]);
    expect(fs.findCalls).to.not.include("/srv/r");
    expect(watcher.dirs().some((d) => d.startsWith("/srv/r"))).to.equal(false);
    host.rows.push(row("r2", { hostId: "ssh:box", path: "/srv/r2" }));
    await service.handleHostEvent("workspace.created");
    expect(fs.findCalls).to.not.include("/srv/r2");
    expect(watcher.dirs().some((d) => d.startsWith("/srv/r2"))).to.equal(false);
  });

  it("ignores the payload: only workspace.list decides the set", async () => {
    const { host, service } = setup();
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    host.rows = [row("a"), row("b")];
    const hostile = new Proxy({}, { get: () => { throw new Error("do not touch the payload"); } });
    await service.handleHostEvent("workspace.created", hostile);
    expect(ids(service)).to.deep.equal(["a", "b"]);
    await service.handleHostEvent("workspace.created", { workspaceListId: "forged", projectId: "p9" });
    expect(ids(service)).to.deep.equal(["a", "b"]);
  });

  it("ignores unknown events without touching the host (workspace.changed is covered by serviceFocus)", async () => {
    const { host, service } = setup();
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    const calls = host.calls.length;
    await service.handleHostEvent("workspace.nonsense");
    await service.handleHostEvent("");
    expect(host.calls).to.have.length(calls);
    expect(ids(service)).to.deep.equal(["a"]);
  });

  it("serializes concurrent events: a stale answer cannot resurrect a removed worktree", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0007-new");
    const release = host.holdNextList(); // the first sync captured [a, b] and waits
    const created = service.handleHostEvent("workspace.created");
    await flush();
    host.rows = [row("a")];
    const removed = service.handleHostEvent("workspace.removed");
    await flush();
    expect(host.count("workspace.list")).to.equal(2); // start + the first event; the second waits its turn
    release();
    await Promise.all([created, removed]);
    expect(ids(service)).to.deep.equal(["a"]);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
  });

  it("a host failure during an event neither throws nor changes the snapshot, and the service recovers", async () => {
    const { host, service } = setup();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      host.rows = [row("a")];
      await service.start();
    await service.settled();
      host.failWith = new Error("host down");
      host.rows = [row("a"), row("b")];
      await service.handleHostEvent("workspace.created");
      await flush();
      expect(ids(service)).to.deep.equal(["a"]);
      host.failWith = undefined;
      await service.handleHostEvent("workspace.created");
      expect(ids(service)).to.deep.equal(["a", "b"]);
      expect(unhandled).to.deep.equal([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("an unresolvable scope never wipes the shown groups, not even when a project switch is allowed", async () => {
    const { host, service } = setup();
    host.rows = [row("a"), row("b")];
    await service.start();
    await service.settled();
    host.focusId = undefined; // nothing focused: resolveScope yields an empty scope
    await service.start(); // same path workspace.changed takes (T020)
    expect(ids(service)).to.deep.equal(["a", "b"]);
  });

  it("a malformed filesystem answer is contained: the worktree stays listed with no specs", async () => {
    const { host, fs, service } = setup();
    fs.malformed = true;
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    expect(service.list().groups[0].specs).to.deep.equal([]);
  });

  it("drops a stale read: an older reread that settles last never overwrites a newer one", async () => {
    const { host, fs, watcher, clock, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();

    const releaseOld = fs.holdNextFind();
    watcher.emit(specsDir("a"));
    clock.advance(DEBOUNCE_MS); // reread #1 starts and sees [first]
    await flush();

    fs.addSpec("/w/a", "0002-second");
    const releaseNew = fs.holdNextFind();
    watcher.emit(specsDir("a"));
    clock.advance(DEBOUNCE_MS); // reread #2 starts and sees [first, second]
    await flush();

    releaseNew();
    await flush();
    expect(service.list().groups[0].specs).to.have.length(2);
    releaseOld();
    await flush();
    expect(service.list().groups[0].specs).to.have.length(2);
  });

  it("applies rereads that settle in order", async () => {
    const { host, fs, watcher, clock, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    const releaseOld = fs.holdNextFind();
    watcher.emit(specsDir("a"));
    clock.advance(DEBOUNCE_MS);
    await flush();
    fs.addSpec("/w/a", "0002-second");
    const releaseNew = fs.holdNextFind();
    watcher.emit(specsDir("a"));
    clock.advance(DEBOUNCE_MS);
    await flush();
    releaseOld();
    await flush();
    expect(service.list().groups[0].specs).to.have.length(1);
    releaseNew();
    await flush();
    expect(service.list().groups[0].specs).to.have.length(2);
  });

  it("a reread that finishes after its worktree was removed does not bring the group back", async () => {
    const { host, fs, watcher, clock, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0007-new");
    await service.start();
    await service.settled();
    const release = fs.holdNextFind();
    watcher.emit(specsDir("b"));
    clock.advance(DEBOUNCE_MS);
    await flush();
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed");
    release();
    await flush();
    expect(ids(service)).to.deep.equal(["a"]);
  });

  it("dispose() closes every watcher, and later events and late reads do nothing", async () => {
    const { host, fs, watcher, clock, service } = setup();
    host.rows = [row("a"), row("b")];
    await service.start();
    await service.settled();
    const release = fs.holdNextFind();
    watcher.emit(specsDir("a"));
    clock.advance(DEBOUNCE_MS);
    await flush();
    service.dispose();
    expect(watcher.closed).to.have.members([specsDir("a"), specsDir("b")]);
    const calls = host.calls.length;
    await service.handleHostEvent("workspace.created");
    expect(host.calls).to.have.length(calls);
    release();
    await flush();
    expect(clock.pending()).to.equal(0);
  });

  it("setSubscribed reaches the coordinator: the scan fallback only runs while subscribed", async () => {
    const { host, fs, watcher, clock, service } = setup();
    watcher.throwing = true; // every worktree falls back to scanning
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    const reads = () => fs.findCalls.length;
    const afterStart = reads();
    clock.advance(SCAN_INTERVAL_MS * 2);
    await flush();
    expect(reads()).to.equal(afterStart); // nobody is looking
    service.setSubscribed(true);
    clock.advance(SCAN_INTERVAL_MS);
    await flush();
    expect(reads()).to.equal(afterStart + 1);
    service.setSubscribed(false);
    clock.advance(SCAN_INTERVAL_MS * 2);
    await flush();
    expect(reads()).to.equal(afterStart + 1);
    service.dispose();
  });

  it("caps the response: an oversized snapshot comes out truncated and under the limit", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a")];
    const title = "T".repeat(190);
    for (let i = 1; i <= 3000; i++) {
      fs.addSpec("/w/a", `${String(i).padStart(4, "0")}-spec`, title);
    }
    await service.start();
    await service.settled();
    const response = service.list();
    expect(response.truncated).to.equal(true);
    expect(Buffer.byteLength(JSON.stringify(response), "utf8")).to.be.at.most(MAX_RESPONSE_BYTES);
    expect(response.groups[0].specs.length).to.be.greaterThan(0);
    expect(response.groups[0].specs.length).to.be.lessThan(3000);
  }).timeout(20000);

  it("propagates the host's truncated flag", async () => {
    const { host, service } = setup();
    host.rows = [row("a")];
    host.listTruncated = true;
    await service.start();
    await service.settled();
    expect(service.list().truncated).to.equal(true);
  });
});

describe("SpecsService: dirExists time limit (T019 note 2)", () => {
  it("a probe that never settles counts as a failure after the limit (falls back to the root)", async () => {
    const { host, watcher, clock, service } = setup({ dirExists: () => new Promise<boolean>(() => {}) });
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    await flush();
    expect(watcher.calls).to.deep.equal([]); // still waiting on the probe
    clock.advance(DIR_EXISTS_TIMEOUT_MS - 1);
    await flush();
    expect(watcher.calls).to.deep.equal([]);
    clock.advance(1);
    await flush();
    expect(watcher.calls).to.deep.equal([{ dir: "/w/a", recursive: false }]);
  });

  it("a probe that answers in time cancels its timer", async () => {
    const { host, watcher, clock, service } = setup({ dirExists: async () => true });
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    await flush();
    expect(watcher.calls).to.deep.equal([{ dir: specsDir("a"), recursive: true }]);
    expect(clock.pending()).to.equal(0);
  });
});

describe("nodeDirExists", () => {
  it("is true only for a real directory", async () => {
    const dir = fsNode.mkdtempSync(path.join(os.tmpdir(), "specs-svc-"));
    try {
      const file = path.join(dir, "f.txt");
      fsNode.writeFileSync(file, "x");
      expect(await nodeDirExists(dir)).to.equal(true);
      expect(await nodeDirExists(file)).to.equal(false);
      expect(await nodeDirExists(path.join(dir, "missing"))).to.equal(false);
      const link = path.join(dir, "specs");
      fsNode.symlinkSync(dir, link, "dir");
      expect(await nodeDirExists(link)).to.equal(false); // lstat: a symlink is not followed
    } finally {
      fsNode.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("WatchCoordinator.unwatch", () => {
  function coordinator() {
    const clock = new FakeClock();
    const watcher = new FakeWatcher();
    const rereads: string[] = [];
    const coord = new WatchCoordinator(watcher, (id) => void rereads.push(id), clock, undefined, () => true);
    return { clock, watcher, rereads, coord };
  }

  it("closes the handle of that worktree only and cancels its pending debounce", () => {
    const { clock, watcher, rereads, coord } = coordinator();
    coord.watch("a", "/w/a/specs");
    coord.watch("b", "/w/b/specs");
    watcher.emit("/w/a/specs");
    coord.unwatch("a");
    expect(watcher.closed).to.deep.equal(["/w/a/specs"]);
    clock.advance(DEBOUNCE_MS);
    expect(rereads).to.deep.equal([]);
    watcher.emit("/w/b/specs");
    clock.advance(DEBOUNCE_MS);
    expect(rereads).to.deep.equal(["b"]);
  });

  it("stops the scan of a worktree in fallback and ignores an unknown id", () => {
    const { clock, watcher, rereads, coord } = coordinator();
    watcher.throwing = true;
    coord.setSubscribed(true);
    coord.watch("a", "/w/a/specs");
    expect(clock.pending()).to.equal(1); // the scan is armed
    coord.unwatch("a");
    expect(clock.pending()).to.equal(0); // unwatch cancels it at once
    coord.unwatch("never-watched");
    clock.advance(SCAN_INTERVAL_MS * 2);
    expect(rereads).to.deep.equal([]);
    expect(clock.pending()).to.equal(0);
  });

  it("forgets the worktree: a later setSubscribed(true) arms no scan for it", () => {
    const { clock, watcher, coord } = coordinator();
    watcher.throwing = true; // the worktree falls back to scanning
    coord.watch("a", "/w/a/specs");
    coord.unwatch("a");
    coord.setSubscribed(true);
    expect(clock.pending()).to.equal(0);
  });
});

/** Reaches the private `changed()` hook (`rev` and `onChanged` hang there). */
function spyChanged(service: SpecsService): { count: number } {
  const spy = { count: 0 };
  (service as unknown as { changed: () => void }).changed = () => void spy.count++;
  return spy;
}

describe("SpecsService: hung dependencies never block the queue (T019 review)", () => {
  it("a read that hangs in one worktree does not keep another worktree's event from showing", async () => {
    const { host, fs, watcher, clock, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    const release = fs.holdNextFind(); // the initial read of `a` hangs
    await service.start();
    await flush();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0007-new");
    await service.handleHostEvent("workspace.created");
    await flush();
    expect(ids(service)).to.deep.equal(["a", "b"]);
    expect(service.list().groups[1].specs).to.have.length(1);
    expect(watcher.dirs()).to.include(specsDir("b"));
    clock.advance(READ_TIMEOUT_MS); // the hung read is given up
    await service.settled();
    release();
    await flush();
    expect(service.list().groups[0].specs).to.deep.equal([]); // its late answer is discarded
  });

  it("a read that exceeds the limit keeps the previous rows", async () => {
    const { host, fs, clock, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    fs.addSpec("/w/a", "0002-second");
    fs.holdNextFind();
    const refreshing = service.refreshWorktree("a");
    await flush();
    clock.advance(READ_TIMEOUT_MS);
    await refreshing;
    expect(service.list().groups[0].specs).to.have.length(1);
  });

  it("a read error keeps the previous rows", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    fs.malformed = true; // buildWorktreeSnapshot rejects
    await service.refreshWorktree("a");
    expect(service.list().groups[0].specs).to.have.length(1);
  });

  it("a workspace.list that never answers times out as unresolvable and releases the queue", async () => {
    const { host, clock, service } = setup();
    host.rows = [row("a")];
    host.holdNextList(); // never released
    const started = service.start();
    await flush();
    clock.advance(HOST_TIMEOUT_MS - 1);
    await flush();
    expect(ids(service)).to.deep.equal([]);
    clock.advance(1);
    await started; // resolved by the time limit
    expect(ids(service)).to.deep.equal([]); // unresolvable: nothing applied
    await service.handleHostEvent("workspace.created"); // the queue is free again
    expect(ids(service)).to.deep.equal(["a"]);
  });

  it("dispose() during a pending workspace.list opens nothing and leaves no timer", async () => {
    const { host, watcher, clock, service } = setup();
    host.rows = [row("a")];
    const release = host.holdNextList();
    const started = service.start();
    await flush();
    expect(clock.pending()).to.equal(1); // the host time limit
    service.dispose();
    expect(clock.pending()).to.equal(0);
    await started; // dispose released the wait
    release();
    await flush();
    expect(watcher.calls).to.deep.equal([]);
    expect(clock.pending()).to.equal(0);
  });

  it("dispose() releases a pending dirExists probe and its timer", async () => {
    const { host, watcher, clock, service } = setup({ dirExists: () => new Promise<boolean>(() => {}) });
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    expect(clock.pending()).to.equal(1); // the probe's time limit
    service.dispose();
    expect(clock.pending()).to.equal(0);
    await flush();
    expect(watcher.calls).to.deep.equal([]);
  });

  it("a dirExists probe that rejects before the limit clears its timer and counts as a failure", async () => {
    const { host, watcher, clock, service } = setup({
      dirExists: async () => {
        throw new Error("EIO");
      },
    });
    host.rows = [row("a")];
    await service.start();
    await service.settled();
    await flush();
    expect(clock.pending()).to.equal(0);
    expect(watcher.calls).to.deep.equal([{ dir: "/w/a", recursive: false }]);
  });
});

describe("SpecsService: lifecycle details (T019 review)", () => {
  it("a worktree removed and created again with the same id is read and watched again", async () => {
    const { host, fs, watcher, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/b", "0007-old");
    await service.start();
    await service.settled();
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed");
    fs.files.clear();
    fs.addSpec("/w/b", "0008-again");
    host.rows = [row("a"), row("b")];
    await service.handleHostEvent("workspace.created");
    await service.settled();
    expect(watcher.dirs().filter((d) => d === specsDir("b"))).to.have.length(2);
    expect(watcher.closed).to.deep.equal([specsDir("b")]);
    expect(service.list().groups[1].specs.map((s) => s.specDirName)).to.deep.equal(["0008-again"]);
  });

  it("a worktree without a branch becomes a group with an empty branch", async () => {
    const { host, service } = setup();
    host.rows = [row("a", { branch: undefined })];
    await service.start();
    expect(service.list().groups[0].branch).to.equal("");
  });

  it("setSubscribed(true) after a worktree was removed does not scan it again", async () => {
    const { host, fs, watcher, clock, service } = setup();
    watcher.throwing = true; // fallback: scanning
    host.rows = [row("a"), row("b")];
    await service.start();
    await service.settled();
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed");
    const before = fs.findCalls.filter((f) => f === "/w/b").length;
    service.setSubscribed(true);
    clock.advance(SCAN_INTERVAL_MS * 3);
    await flush();
    expect(fs.findCalls.filter((f) => f === "/w/b")).to.have.length(before);
    expect(fs.findCalls.filter((f) => f === "/w/a").length).to.be.greaterThan(1);
  });

  it("a read that settles after dispose or after its worktree was removed does not call changed()", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a"), row("b")];
    fs.addSpec("/w/a", "0001-first");
    fs.addSpec("/w/b", "0002-second");
    await service.start();
    await service.settled();
    const spy = spyChanged(service);

    const releaseB = fs.holdNextFind();
    const readingB = service.refreshWorktree("b");
    await flush();
    host.rows = [row("a")];
    await service.handleHostEvent("workspace.removed");
    const afterRemoval = spy.count;
    releaseB();
    await readingB;
    expect(spy.count).to.equal(afterRemoval);

    const releaseA = fs.holdNextFind();
    const readingA = service.refreshWorktree("a");
    await flush();
    service.dispose();
    releaseA();
    await readingA;
    expect(spy.count).to.equal(afterRemoval);
  });

  it("pathOf gives the path of a known local worktree only", async () => {
    const { host, service } = setup();
    host.rows = [row("a"), row("r", { hostId: "ssh:box", path: "/srv/r" }), row("b")];
    await service.start();
    expect(service.pathOf("a")).to.equal("/w/a");
    expect(service.pathOf("r")).to.equal(undefined);
    expect(service.pathOf("nope")).to.equal(undefined);
    host.rows = [row("a"), row("r", { hostId: "ssh:box", path: "/srv/r" })];
    await service.handleHostEvent("workspace.removed");
    expect(service.pathOf("b")).to.equal(undefined);
    expect(JSON.stringify(service.list())).to.not.contain("/w/");
  });

  it("refreshWorktree rereads the worktree, ignores unknown and remote ids, and stops after dispose", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a"), row("r", { hostId: "ssh:box", path: "/srv/r" })];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    fs.addSpec("/w/a", "0002-second");
    await service.refreshWorktree("a");
    expect(service.list().groups[0].specs).to.have.length(2);
    const reads = fs.findCalls.length;
    await service.refreshWorktree("r");
    await service.refreshWorktree("nope");
    expect(fs.findCalls).to.have.length(reads);
    service.dispose();
    await service.refreshWorktree("a");
    expect(fs.findCalls).to.have.length(reads);
  });

  it("refreshWorktree respects the generation: an older read that settles last is dropped", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    await service.start();
    await service.settled();
    const releaseOld = fs.holdNextFind();
    const older = service.refreshWorktree("a"); // sees [first]
    await flush();
    fs.addSpec("/w/a", "0002-second");
    await service.refreshWorktree("a"); // sees [first, second]
    releaseOld();
    await older;
    expect(service.list().groups[0].specs).to.have.length(2);
  });

  it("settled() waits for the reads in flight", async () => {
    const { host, fs, service } = setup();
    host.rows = [row("a")];
    fs.addSpec("/w/a", "0001-first");
    const release = fs.holdNextFind();
    await service.start();
    let done = false;
    void service.settled().then(() => (done = true));
    await flush();
    expect(done).to.equal(false);
    release();
    await flush();
    expect(done).to.equal(true);
    expect(service.list().groups[0].specs).to.have.length(1);
  });
});

describe("withTimeout", () => {
  it("passes the value through and clears its timer", async () => {
    const clock = new FakeClock();
    expect(await withTimeout(Promise.resolve(7), 100, clock)).to.equal(7);
    expect(clock.pending()).to.equal(0);
  });

  it("propagates a rejection and clears its timer", async () => {
    const clock = new FakeClock();
    const boom = new Error("boom");
    let caught: unknown;
    await withTimeout(Promise.reject(boom), 100, clock).catch((e) => (caught = e));
    expect(caught).to.equal(boom);
    expect(clock.pending()).to.equal(0);
  });

  it("rejects once the limit passes, and a late settle is not an unhandled rejection", async () => {
    const clock = new FakeClock();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      let rejectLate!: (e: Error) => void;
      const slow = new Promise<number>((_resolve, reject) => (rejectLate = reject));
      let caught: unknown;
      const waiting = withTimeout(slow, 100, clock).catch((e) => (caught = e));
      clock.advance(99);
      await flush();
      expect(caught).to.equal(undefined);
      clock.advance(1);
      await waiting;
      expect(caught).to.be.instanceOf(Error);
      rejectLate(new Error("late"));
      await flush();
      expect(unhandled).to.deep.equal([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
