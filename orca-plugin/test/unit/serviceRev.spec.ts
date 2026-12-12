import { expect } from "chai";
import * as path from "node:path";
import { capResponse } from "../../src/specs/snapshot";
import { SpecsService } from "../../src/specs/service";
import { DEBOUNCE_MS } from "../../src/specs/watch";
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
  watch(dir: string, onEvent: () => void, _onError?: (e: Error) => void, _o?: WatchOptions): WatchHandle {
    this.active.set(dir, onEvent);
    return { close: () => void this.active.delete(dir) };
  }
  emit(dir: string): void {
    this.active.get(dir)!();
  }
}

class FakeHost implements HostPort {
  rows: Array<Record<string, unknown>> = [];
  /** Focused workspace; defaults to the first row. */
  focusId: string | undefined;
  async call(method: string): Promise<unknown> {
    if (method === "workspace.readContext") return { workspaceId: this.focusId ?? this.rows[0]?.id };
    if (method === "workspace.list") return { workspaces: this.rows.map((r) => ({ ...r })), truncated: false };
    throw new Error(`unexpected host call ${method}`);
  }
}

function wt(id: string): Record<string, unknown> {
  return { id, kind: "worktree", name: id, projectId: "p1", path: `/w/${id}`, branch: id, hostId: "local" };
}

class FakeFs implements FileSystem {
  files = new Map<string, string>();
  private gates: Array<Promise<void>> = [];
  findCalls = 0;
  holdNextFind(): () => void {
    let release!: () => void;
    this.gates.push(new Promise<void>((resolve) => (release = resolve)));
    return release;
  }
  setSpec(worktree: string, dir: string, taskStatus?: string): void {
    this.files.set(
      path.join(worktree, "specs", dir, "spec.md"),
      `# Feature specification: ${dir}\n\n**Status:** Approved\n**Branch:** feature/x\n`,
    );
    if (taskStatus) {
      this.files.set(
        path.join(worktree, "specs", dir, "tasks.md"),
        `### T001 — Do it\n\n- **Status:** ${taskStatus}\n`,
      );
    }
  }
  async findFiles(folder: string, pattern: string): Promise<string[]> {
    this.findCalls += 1;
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

function setup(onChanged?: (event: { rev: number }) => void) {
  const host = new FakeHost();
  const fs = new FakeFs();
  const watcher = new FakeWatcher();
  const clock = new FakeClock();
  const events: number[] = [];
  const service = new SpecsService({
    host,
    fs,
    watcher,
    clock,
    dirExists: () => true,
    onChanged:
      onChanged ??
      ((event) => {
        events.push(event.rev);
      }),
  });
  return { host, fs, watcher, clock, service, events };
}

/** One worktree "a" with one spec whose only task is `in_progress`; started and settled. */
async function started(onChanged?: (event: { rev: number }) => void) {
  const ctx = setup(onChanged);
  ctx.host.rows = [wt("a")];
  ctx.fs.setSpec("/w/a", "0001-first", "in_progress");
  await ctx.service.start();
  await ctx.service.settled();
  return ctx;
}

describe("SpecsService: rev and onChanged (T021)", () => {
  let unhandled: unknown[];
  const onUnhandled = (reason: unknown) => void unhandled.push(reason);
  beforeEach(() => {
    unhandled = [];
    process.on("unhandledRejection", onUnhandled);
  });
  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });

  it("starts at rev 0, and each notification carries the rev list() then reports", async () => {
    const { service, events } = await started();
    expect(events.length).to.be.greaterThan(0);
    expect(events).to.deep.equal(events.map((_, i) => i + 1)); // 1, 2, ... one step each
    expect(service.list().rev).to.equal(events[events.length - 1]);
    const fresh = setup();
    expect(fresh.service.list().rev).to.equal(0);
    expect(fresh.events).to.deep.equal([]);
  });

  it("a change that alters the snapshot (task in_progress -> done) bumps rev by 1 and notifies once", async () => {
    const { fs, service, events } = await started();
    const before = service.list();
    expect(before.groups[0].specs[0].tasksDone).to.equal(0);
    const count = events.length;
    fs.setSpec("/w/a", "0001-first", "done");
    await service.refreshWorktree("a");
    const after = service.list();
    expect(after.groups[0].specs[0].tasksDone).to.equal(1);
    expect(after.rev).to.equal(before.rev + 1);
    expect(events).to.have.length(count + 1);
    expect(events[events.length - 1]).to.equal(after.rev);
  });

  it("a reread with an identical snapshot neither bumps rev nor notifies", async () => {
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

  it("a burst of 20 watcher events in 50 ms notifies once (debounce)", async () => {
    const { fs, watcher, clock, service, events } = await started();
    const rev = service.list().rev;
    const count = events.length;
    const finds = fs.findCalls;
    fs.setSpec("/w/a", "0001-first", "done");
    for (let i = 0; i < 20; i += 1) {
      watcher.emit(path.join("/w/a", "specs"));
      clock.advance(2.5);
    }
    await flush(); // let any (wrongly) immediate read finish before asserting
    await service.settled();
    expect(events).to.have.length(count); // still inside the debounce window
    expect(fs.findCalls).to.equal(finds); // and nothing was read yet
    clock.advance(DEBOUNCE_MS);
    await flush();
    await service.settled();
    expect(fs.findCalls).to.equal(finds + 1); // one read for the whole burst
    expect(events).to.have.length(count + 1);
    expect(service.list().rev).to.equal(rev + 1);
  });

  it("a focus change alone (workspace.changed to another worktree) bumps rev by 1 and notifies once", async () => {
    const { host, fs, service, events } = setup();
    host.rows = [wt("a"), wt("b")];
    host.focusId = "a";
    fs.setSpec("/w/a", "0001-first", "pending");
    fs.setSpec("/w/b", "0002-second", "pending");
    await service.start();
    await service.settled();
    const before = service.list();
    const count = events.length;
    host.focusId = "b";
    await service.handleHostEvent("workspace.changed");
    await service.settled();
    const after = service.list();
    expect(after.groups.map((g) => g.current)).to.deep.equal([false, true]);
    expect(after.rev).to.equal(before.rev + 1);
    expect(events).to.have.length(count + 1);
    expect(events[events.length - 1]).to.equal(after.rev);
    // the same focus again changes nothing
    await service.handleHostEvent("workspace.changed");
    await service.settled();
    expect(service.list().rev).to.equal(after.rev);
    expect(events).to.have.length(count + 1);
  });

  it("list() carries an epoch that never changes while this service runs, whatever the rev does", async () => {
    const { fs, service } = await started();
    const first = service.list();
    expect(first.epoch).to.be.a("string").and.not.equal("");
    fs.setSpec("/w/a", "0001-first", "done");
    await service.refreshWorktree("a");
    const second = service.list();
    expect(second.rev).to.be.greaterThan(first.rev);
    expect(second.epoch).to.equal(first.epoch);
  });

  it("two services (two activations: rev restarts at 0 in each) never share an epoch", async () => {
    const epochs = new Set<string | undefined>();
    for (let i = 0; i < 50; i += 1) epochs.add(setup().service.list().epoch);
    expect(epochs.size).to.equal(50);
    expect(epochs.has(undefined)).to.equal(false);
  });

  it("an epoch given by the caller is the one reported (a test seam)", () => {
    const service = new SpecsService({
      host: new FakeHost(),
      fs: new FakeFs(),
      watcher: new FakeWatcher(),
      clock: new FakeClock(),
      dirExists: () => true,
      epoch: "run-7",
    });
    expect(service.list().epoch).to.equal("run-7");
  });

  it("the epoch survives the response cap (a cut list still says which run it belongs to)", () => {
    const capped = capResponse({ epoch: "run-7", rev: 3, truncated: false, groups: [{ workspaceId: "a", name: "a", branch: "a", current: false, remote: false, specs: [] }] }, 10);
    expect(capped.epoch).to.equal("run-7");
  });

  it("an empty scope at start neither notifies nor bumps rev", async () => {
    const { host, service, events } = setup();
    // The focus resolves to a project but its only row has no path: a scope with no worktree,
    // so `reconcile` runs and calls `changed()` over an empty snapshot.
    host.rows = [{ ...wt("a"), path: "" }];
    await service.start();
    await service.settled();
    (service as unknown as { changed(): void }).changed();
    expect(service.list().rev).to.equal(0);
    expect(service.list().groups).to.deep.equal([]);
    expect(events).to.deep.equal([]);
  });

  it("rev never decreases, also when a group goes away and comes back", async () => {
    const { host, fs, service } = await started();
    const seen: number[] = [service.list().rev];
    const step = async (action: () => Promise<void>) => {
      await action();
      await service.settled();
      seen.push(service.list().rev);
    };
    host.rows = [wt("a"), wt("b")];
    fs.setSpec("/w/b", "0002-second", "pending");
    await step(() => service.handleHostEvent("workspace.created"));
    host.rows = [wt("a")];
    await step(() => service.handleHostEvent("workspace.removed"));
    host.rows = [wt("a"), wt("b")];
    await step(() => service.handleHostEvent("workspace.created"));
    for (let i = 1; i < seen.length; i += 1) expect(seen[i]).to.be.at.least(seen[i - 1]);
    expect(seen[seen.length - 1]).to.be.greaterThan(seen[0]);
  });

  it("an onChanged that throws does not break the read, the queue or the process", async () => {
    let calls = 0;
    const { host, fs, service } = await started(() => {
      calls += 1;
      throw new Error("boom");
    });
    expect(calls).to.be.greaterThan(0);
    fs.setSpec("/w/a", "0001-first", "done");
    await service.refreshWorktree("a");
    expect(service.list().groups[0].specs[0].tasksDone).to.equal(1);
    host.rows = [wt("a"), wt("b")];
    fs.setSpec("/w/b", "0002-second", "pending");
    await service.handleHostEvent("workspace.created");
    await service.settled();
    expect(service.list().groups.map((g) => g.workspaceId)).to.deep.equal(["a", "b"]);
    await flush();
    expect(unhandled).to.deep.equal([]);
  });

  it("read() and reconcile() contain a throwing onChanged themselves (no outer net needed)", async () => {
    const { fs, service } = await started(() => {
      throw new Error("boom");
    });
    const inner = service as unknown as {
      read(id: string): Promise<void>;
      reconcile(scope: unknown): void;
    };
    fs.setSpec("/w/a", "0001-first", "done");
    await inner.read("a"); // would reject if the notice escaped
    expect(() =>
      inner.reconcile({ projectId: "p1", worktrees: [], truncated: true }),
    ).to.not.throw();
  });

  it("an onChanged that rejects raises no unhandled rejection", async () => {
    const { fs, service } = await started((async () => {
      throw new Error("async boom");
    }) as unknown as (event: { rev: number }) => void);
    fs.setSpec("/w/a", "0001-first", "done");
    await service.refreshWorktree("a");
    await flush();
    await flush();
    expect(service.list().groups[0].specs[0].tasksDone).to.equal(1);
    expect(unhandled).to.deep.equal([]);
  });

  it("settled() tolerates a read that rejects and drops it from the in-flight set", async () => {
    const { service } = await started();
    (service as unknown as { read: () => Promise<void> }).read = () =>
      Promise.reject(new Error("read blew up"));
    await service.refreshWorktree("a"); // never rejects
    await service.settled(); // returns instead of spinning on a stuck entry
    expect((service as unknown as { reads: Set<unknown> }).reads.size).to.equal(0);
    await flush();
    expect(unhandled).to.deep.equal([]);
  });

  it("after dispose nothing notifies, not even a read that finishes late", async () => {
    const { fs, service, events } = await started();
    fs.setSpec("/w/a", "0001-first", "done");
    const release = fs.holdNextFind();
    const pending = service.refreshWorktree("a");
    const count = events.length;
    service.dispose();
    release();
    await pending;
    await service.handleHostEvent("workspace.created");
    expect(events).to.have.length(count);
  });

  it("changed() itself does not notify once disposed", async () => {
    const { service, events } = await started();
    service.dispose();
    const count = events.length;
    const inner = service as unknown as { scope: unknown; changed(): void };
    inner.scope = { worktrees: [], truncated: true }; // a visible difference
    inner.changed();
    expect(events).to.have.length(count);
  });
});
