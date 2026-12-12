import { expect } from "chai";
import { WatchCoordinator } from "../../src/specs/watch";
import type { Clock } from "../../src/specs/watch";
import type { Watcher, WatchHandle } from "../../src/specs/ports";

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
  emit = new Map<string, () => void>();
  closed: string[] = [];
  watch(dir: string, onEvent: () => void): WatchHandle {
    this.emit.set(dir, onEvent);
    return { close: () => void this.closed.push(dir) };
  }
}

function setup(
  onReread?: (id: string) => void | Promise<void>,
  onError?: (id: string, err: unknown) => void,
) {
  const clock = new FakeClock();
  const watcher = new FakeWatcher();
  const rereads: string[] = [];
  const coord = new WatchCoordinator(
    watcher,
    (id) => {
      rereads.push(id);
      return onReread?.(id);
    },
    clock,
    onError,
  );
  return { clock, watcher, rereads, coord };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("WatchCoordinator debounce", () => {
  it("coalesces 10 events in 100 ms into one reread 250 ms after the last", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("wt1", "/wt1/specs");
    for (let i = 0; i < 10; i++) {
      watcher.emit.get("/wt1/specs")!();
      if (i < 9) clock.advance(10);
    }
    clock.advance(249);
    expect(rereads).to.deep.equal([]);
    clock.advance(1);
    expect(rereads).to.deep.equal(["wt1"]);
    clock.advance(1000);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("debounces two worktrees independently", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("a", "/a/specs");
    coord.watch("b", "/b/specs");
    watcher.emit.get("/a/specs")!();
    clock.advance(100);
    watcher.emit.get("/b/specs")!();
    clock.advance(150);
    expect(rereads).to.deep.equal(["a"]);
    clock.advance(100);
    expect(rereads).to.deep.equal(["a", "b"]);
  });

  it("dispose cancels pending timers and closes watchers", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("a", "/a/specs");
    coord.watch("b", "/b/specs");
    watcher.emit.get("/a/specs")!();
    expect(clock.pending()).to.equal(1);
    coord.dispose();
    expect(clock.pending()).to.equal(0);
    clock.advance(1000);
    expect(rereads).to.deep.equal([]);
    expect(watcher.closed).to.have.members(["/a/specs", "/b/specs"]);
  });

  it("ignores events arriving after dispose", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("a", "/a/specs");
    const emit = watcher.emit.get("/a/specs")!;
    coord.dispose();
    emit();
    expect(clock.pending()).to.equal(0);
    clock.advance(1000);
    expect(rereads).to.deep.equal([]);
  });

  it("does not reread when dispose happens while the timer callback is already queued", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("a", "/a/specs");
    watcher.emit.get("/a/specs")!();
    // Simulate a clock whose clearTimeout cannot stop an already-fired callback.
    clock.clearTimeout = () => undefined;
    coord.dispose();
    clock.advance(1000);
    expect(rereads).to.deep.equal([]);
  });

  it("throws when watch is called after dispose", () => {
    const { coord } = setup();
    coord.dispose();
    expect(() => coord.watch("a", "/a/specs")).to.throw("WatchCoordinator is disposed");
  });

  it("reports a throwing onReread to onError and keeps debouncing", () => {
    const errors: Array<[string, unknown]> = [];
    const boom = new Error("boom");
    let fail = true;
    const { clock, watcher, rereads, coord } = setup(
      () => {
        if (fail) throw boom;
      },
      (id, err) => errors.push([id, err]),
    );
    coord.watch("a", "/a/specs");
    watcher.emit.get("/a/specs")!();
    expect(() => clock.advance(250)).to.not.throw();
    expect(errors).to.deep.equal([["a", boom]]);
    fail = false;
    watcher.emit.get("/a/specs")!();
    clock.advance(250);
    expect(rereads).to.deep.equal(["a", "a"]);
    expect(errors).to.have.length(1);
  });

  it("reports a rejected onReread promise to onError and keeps debouncing", async () => {
    const errors: Array<[string, unknown]> = [];
    const boom = new Error("rejected");
    let fail = true;
    const { clock, watcher, rereads, coord } = setup(
      async () => {
        if (fail) throw boom;
      },
      (id, err) => errors.push([id, err]),
    );
    coord.watch("a", "/a/specs");
    watcher.emit.get("/a/specs")!();
    clock.advance(250);
    await flush();
    expect(errors).to.deep.equal([["a", boom]]);
    fail = false;
    watcher.emit.get("/a/specs")!();
    clock.advance(250);
    await flush();
    expect(rereads).to.deep.equal(["a", "a"]);
    expect(errors).to.have.length(1);
  });

  it("swallows a throwing onReread when no onError is given", () => {
    const { clock, watcher, coord } = setup(() => {
      throw new Error("boom");
    });
    coord.watch("a", "/a/specs");
    watcher.emit.get("/a/specs")!();
    expect(() => clock.advance(250)).to.not.throw();
  });

  it("replaces the previous watch for the same worktree", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("a", "/old/specs");
    const staleEmit = watcher.emit.get("/old/specs")!;
    coord.watch("a", "/new/specs");
    expect(watcher.closed).to.deep.equal(["/old/specs"]);
    watcher.emit.get("/new/specs")!();
    expect(clock.pending()).to.equal(1);
    clock.advance(200);
    staleEmit(); // late event from the replaced watcher must not postpone the reread
    expect(clock.pending()).to.equal(1);
    clock.advance(50);
    expect(rereads).to.deep.equal(["a"]);
  });
});
