import { expect } from "chai";
import { WatchCoordinator } from "../../src/specs/watch";
import type { Clock } from "../../src/specs/watch";
import type { WatchHandle, WatchOptions, Watcher } from "../../src/specs/ports";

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

interface Watch {
  onEvent: () => void;
  onError?: (err: Error) => void;
  options?: WatchOptions;
}

class FakeWatcher implements Watcher {
  active = new Map<string, Watch>();
  calls: Array<{ dir: string; recursive: boolean | undefined }> = [];
  closed: string[] = [];
  throwOn = new Set<string>();
  closeThrows = new Set<string>();
  watch(
    dir: string,
    onEvent: () => void,
    onError?: (err: Error) => void,
    options?: WatchOptions,
  ): WatchHandle {
    this.calls.push({ dir, recursive: options?.recursive });
    if (this.throwOn.has(dir)) throw new Error(`cannot watch ${dir}`);
    this.active.set(dir, { onEvent, onError, options });
    return {
      close: () => {
        this.closed.push(dir);
        if (this.closeThrows.has(dir)) throw new Error(`cannot close ${dir}`);
      },
    };
  }
  emit(dir: string): void {
    this.active.get(dir)!.onEvent();
  }
  fail(dir: string, error = new Error("watcher failed")): void {
    this.active.get(dir)!.onError!(error);
  }
}

function setup(
  opts: {
    dirs?: string[];
    asyncExists?: boolean;
    onReread?: (id: string) => void | Promise<void>;
    onError?: (id: string, err: unknown) => void | Promise<void>;
  } = {},
) {
  const clock = new FakeClock();
  const watcher = new FakeWatcher();
  const dirs = new Set(opts.dirs ?? []);
  const rereads: string[] = [];
  const coord = new WatchCoordinator(
    watcher,
    (id) => {
      rereads.push(id);
      return opts.onReread?.(id);
    },
    clock,
    opts.onError,
    (path) => (opts.asyncExists ? Promise.resolve(dirs.has(path)) : dirs.has(path)),
  );
  return { clock, watcher, dirs, rereads, coord };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("WatchCoordinator fallback scan", () => {
  it("rescans every 2000 ms while subscribed when watch throws", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    clock.advance(1999);
    expect(rereads).to.deep.equal([]);
    clock.advance(1);
    expect(rereads).to.deep.equal(["wt1"]);
    clock.advance(4000);
    expect(rereads).to.deep.equal(["wt1", "wt1", "wt1"]);
  });

  it("rescans every 2000 ms while subscribed when the watcher emits an error", () => {
    const errors: Array<[string, unknown]> = [];
    const boom = new Error("EMFILE");
    const { clock, watcher, rereads, coord } = setup({
      dirs: ["/wt1/specs"],
      onError: (id, err) => void errors.push([id, err]),
    });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    clock.advance(10_000);
    expect(rereads).to.deep.equal([]);
    watcher.fail("/wt1/specs", boom);
    expect(errors).to.deep.equal([["wt1", boom]]);
    expect(watcher.closed).to.deep.equal(["/wt1/specs"]);
    clock.advance(1999);
    expect(rereads).to.deep.equal([]);
    clock.advance(1);
    expect(rereads).to.deep.equal(["wt1"]);
    clock.advance(2000);
    expect(rereads).to.deep.equal(["wt1", "wt1"]);
  });

  it("stops scanning when unsubscribed and resumes when subscribed again", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    clock.advance(2000);
    expect(rereads).to.have.length(1);
    coord.setSubscribed(false);
    expect(clock.pending()).to.equal(0);
    clock.advance(10_000);
    expect(rereads).to.have.length(1);
    coord.setSubscribed(true);
    clock.advance(2000);
    expect(rereads).to.have.length(2);
  });

  it("does not scan a failed watch until a subscriber appears", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.watch("wt1", "/wt1/specs");
    clock.advance(10_000);
    expect(rereads).to.deep.equal([]);
    expect(clock.pending()).to.equal(0);
    coord.setSubscribed(true);
    clock.advance(2000);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("ignores late events and errors from a handle that already failed", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    const stale = watcher.active.get("/wt1/specs")!;
    watcher.fail("/wt1/specs");
    stale.onEvent();
    stale.onError!(new Error("again"));
    expect(clock.pending()).to.equal(1); // only the scan timer
    expect(watcher.closed).to.have.length(1);
    clock.advance(2000);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("stops scanning on dispose and after the watch is replaced", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/a/specs", "/b/specs"] });
    watcher.throwOn.add("/a/specs");
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    coord.watch("a", "/b/specs"); // replacement heals the worktree
    expect(clock.pending()).to.equal(0);
    clock.advance(10_000);
    expect(rereads).to.deep.equal([]);
    watcher.throwOn.add("/b/specs");
    coord.watch("a", "/b/specs");
    expect(clock.pending()).to.equal(1);
    coord.dispose();
    expect(clock.pending()).to.equal(0);
    clock.advance(10_000);
    expect(rereads).to.deep.equal([]);
  });

  it("does not scan when the watcher works, even with a subscriber", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    clock.advance(20_000);
    expect(rereads).to.deep.equal([]);
    expect(clock.pending()).to.equal(0);
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(rereads).to.deep.equal(["wt1"]);
    clock.advance(20_000);
    expect(rereads).to.deep.equal(["wt1"]);
  });
});

describe("WatchCoordinator missing specs directory", () => {
  it("watches the specs directory recursively when it exists", () => {
    const { watcher, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.watch("wt1", "/wt1/specs");
    expect(watcher.calls).to.deep.equal([{ dir: "/wt1/specs", recursive: true }]);
  });

  it("watches the worktree root without recursion when specs is missing", () => {
    const { clock, watcher, rereads, coord } = setup();
    coord.watch("wt1", "/wt1/specs");
    expect(watcher.calls).to.deep.equal([{ dir: "/wt1", recursive: false }]);
    watcher.emit("/wt1"); // unrelated change at the root
    clock.advance(1000);
    expect(watcher.calls).to.have.length(1);
    expect(rereads).to.deep.equal([]);
  });

  it("switches to a recursive specs watch on the event that creates specs", () => {
    const { clock, watcher, dirs, rereads, coord } = setup();
    coord.watch("wt1", "/wt1/specs");
    dirs.add("/wt1/specs");
    watcher.emit("/wt1");
    expect(watcher.closed).to.deep.equal(["/wt1"]);
    expect(watcher.calls[1]).to.deep.equal({ dir: "/wt1/specs", recursive: true });
    clock.advance(250);
    expect(rereads).to.deep.equal(["wt1"]);
    // The specs watcher now drives rereads; the closed root handle is ignored.
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(rereads).to.deep.equal(["wt1", "wt1"]);
  });

  it("detects specs through an async existence check", async () => {
    const { clock, watcher, dirs, rereads, coord } = setup({ asyncExists: true });
    coord.watch("wt1", "/wt1/specs");
    await flush();
    expect(watcher.calls).to.deep.equal([{ dir: "/wt1", recursive: false }]);
    dirs.add("/wt1/specs");
    watcher.emit("/wt1");
    await flush();
    expect(watcher.closed).to.deep.equal(["/wt1"]);
    expect(watcher.calls[1]).to.deep.equal({ dir: "/wt1/specs", recursive: true });
    clock.advance(250);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("drops an async probe whose watch was replaced meanwhile", async () => {
    const { watcher, coord } = setup({ asyncExists: true, dirs: ["/b/specs"] });
    coord.watch("a", "/a/specs");
    coord.watch("a", "/b/specs");
    await flush();
    expect(watcher.calls).to.deep.equal([{ dir: "/b/specs", recursive: true }]);
  });

  it("falls back to scanning when the root watch itself fails", () => {
    const { clock, watcher, rereads, coord } = setup();
    watcher.throwOn.add("/wt1");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    clock.advance(2000);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("falls back to scanning when the specs watch fails after the switch", () => {
    const { clock, watcher, dirs, rereads, coord } = setup();
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    dirs.add("/wt1/specs");
    watcher.throwOn.add("/wt1/specs");
    watcher.emit("/wt1");
    clock.advance(250); // debounced reread for the new specs directory
    expect(rereads).to.deep.equal(["wt1"]);
    clock.advance(1750);
    expect(rereads).to.deep.equal(["wt1", "wt1"]); // first scan tick
  });
});

describe("WatchCoordinator hardening", () => {
  it("does not leak an unhandledRejection when an async onError rejects", async () => {
    const leaked: unknown[] = [];
    const listener = (reason: unknown) => void leaked.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const { clock, watcher, coord } = setup({
        dirs: ["/a/specs"],
        onReread: () => {
          throw new Error("reread failed");
        },
        onError: async () => {
          throw new Error("onError failed");
        },
      });
      coord.watch("a", "/a/specs");
      watcher.emit("/a/specs");
      clock.advance(250); // reread fails -> onError rejects
      watcher.fail("/a/specs"); // watcher error -> onError rejects
      await flush();
      await flush();
      expect(leaked).to.deep.equal([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("dispose closes the remaining handles when one close throws", () => {
    const { watcher, coord } = setup({ dirs: ["/a/specs", "/b/specs", "/c/specs"] });
    coord.watch("a", "/a/specs");
    coord.watch("b", "/b/specs");
    coord.watch("c", "/c/specs");
    watcher.closeThrows.add("/b/specs");
    expect(() => coord.dispose()).to.not.throw();
    expect(watcher.closed).to.have.members(["/a/specs", "/b/specs", "/c/specs"]);
  });

  it("replacing a watch still installs the new one when the old close throws", () => {
    const { watcher, coord } = setup({ dirs: ["/old/specs", "/new/specs"] });
    coord.watch("a", "/old/specs");
    watcher.closeThrows.add("/old/specs");
    expect(() => coord.watch("a", "/new/specs")).to.not.throw();
    expect(watcher.active.has("/new/specs")).to.equal(true);
  });
});

/** dirExists whose answer is a snapshot taken at call time but delivered later. */
function snapshotExists(dirs: Set<string>) {
  const pending: Array<() => void> = [];
  const fn = (path: string): Promise<boolean> => {
    const snapshot = dirs.has(path);
    return new Promise<boolean>((resolve) => pending.push(() => resolve(snapshot)));
  };
  const settleAll = async (): Promise<void> => {
    while (pending.length > 0) {
      pending.splice(0).forEach((resolve) => resolve());
      await flush();
    }
  };
  return { fn, pending, settleAll };
}

/** dirExists whose every answer is resolved by hand, in call order. */
function manualExists() {
  const resolvers: Array<(found: boolean) => void> = [];
  const fn = (): Promise<boolean> => new Promise<boolean>((resolve) => resolvers.push(resolve));
  return { fn, resolvers };
}

function build(
  dirExists: (path: string) => boolean | Promise<boolean>,
  onReread: (id: string) => void | Promise<void> = () => {},
  clock: FakeClock = new FakeClock(),
) {
  const watcher = new FakeWatcher();
  const coord = new WatchCoordinator(watcher, onReread, clock, undefined, dirExists);
  return { watcher, coord, clock };
}

describe("WatchCoordinator root probe races", () => {
  it("does not lose the event that creates specs while a probe is pending", async () => {
    const dirs = new Set<string>();
    const probe = snapshotExists(dirs);
    const { watcher, coord } = build(probe.fn);
    coord.watch("wt1", "/wt1/specs");
    await probe.settleAll(); // initial probe: no specs -> root watch
    watcher.emit("/wt1"); // unrelated event (.git): probe snapshot says false
    dirs.add("/wt1/specs"); // mkdir specs
    watcher.emit("/wt1"); // the creating event arrives while the probe is pending
    await probe.settleAll();
    expect(watcher.calls.filter((c) => c.dir === "/wt1/specs")).to.deep.equal([
      { dir: "/wt1/specs", recursive: true },
    ]);
    expect(watcher.closed).to.deep.equal(["/wt1"]);
  });

  it("re-probes right after opening the root watch when specs appeared meanwhile", () => {
    const dirs = new Set<string>();
    const clock = new FakeClock();
    const rereads: string[] = [];
    const { watcher, coord } = build((p) => dirs.has(p), (id) => void rereads.push(id), clock);
    const opened = watcher.watch.bind(watcher);
    watcher.watch = (dir, onEvent, onError, options) => {
      if (dir === "/wt1") dirs.add("/wt1/specs"); // created between the decision and the open
      return opened(dir, onEvent, onError, options);
    };
    coord.watch("wt1", "/wt1/specs");
    expect(watcher.calls).to.deep.equal([
      { dir: "/wt1", recursive: false },
      { dir: "/wt1/specs", recursive: true },
    ]);
    expect(watcher.closed).to.deep.equal(["/wt1"]);
    clock.advance(250);
    expect(rereads).to.deep.equal(["wt1"]);
  });
});

describe("WatchCoordinator existence probe contract", () => {
  it("treats a rejecting or throwing dirExists as missing specs", async () => {
    const rejecting = build(() => Promise.reject(new Error("boom")));
    rejecting.coord.watch("a", "/a/specs");
    await flush();
    expect(rejecting.watcher.calls).to.deep.equal([{ dir: "/a", recursive: false }]);
    const throwing = build(() => {
      throw new Error("boom");
    });
    throwing.coord.watch("a", "/a/specs");
    expect(throwing.watcher.calls).to.deep.equal([{ dir: "/a", recursive: false }]);
  });

  it("runs the callback once when it throws on the sync path", () => {
    const clock = new FakeClock();
    clock.setTimeout = () => {
      throw new Error("clock");
    };
    const { watcher, coord } = build(() => true, undefined, clock);
    coord.setSubscribed(true);
    watcher.throwOn.add("/a/specs"); // failure -> startScan -> clock throws inside the callback
    expect(() => coord.watch("a", "/a/specs")).to.throw("clock");
    expect(watcher.calls).to.deep.equal([{ dir: "/a/specs", recursive: true }]);
  });

  it("runs the callback once and leaks no rejection when it throws on the async path", async () => {
    const leaked: unknown[] = [];
    const listener = (reason: unknown) => void leaked.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const clock = new FakeClock();
      clock.setTimeout = () => {
        throw new Error("clock");
      };
      const { watcher, coord } = build(() => Promise.resolve(true), undefined, clock);
      coord.setSubscribed(true);
      watcher.throwOn.add("/a/specs");
      coord.watch("a", "/a/specs");
      await flush();
      await flush();
      expect(watcher.calls).to.deep.equal([{ dir: "/a/specs", recursive: true }]);
      expect(leaked).to.deep.equal([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("discards a probe that resolves after dispose", async () => {
    const probe = manualExists();
    const { watcher, coord } = build(probe.fn);
    coord.watch("a", "/a/specs");
    coord.dispose();
    probe.resolvers[0](true);
    await flush();
    expect(watcher.calls).to.deep.equal([]);
    expect(watcher.closed).to.deep.equal([]);
  });

  it("discards a root probe that resolves after dispose without orphan handles", async () => {
    const dirs = new Set<string>();
    const probe = snapshotExists(dirs);
    const { watcher, coord } = build(probe.fn);
    coord.watch("a", "/a/specs");
    await probe.settleAll();
    watcher.emit("/a");
    coord.dispose();
    dirs.add("/a/specs");
    await probe.settleAll();
    expect(watcher.calls).to.deep.equal([{ dir: "/a", recursive: false }]);
    expect(watcher.closed).to.deep.equal(["/a"]);
  });

  it("discards a probe that resolves after the same id was watched again", async () => {
    const probe = manualExists();
    const { watcher, coord } = build(probe.fn);
    coord.watch("a", "/a/specs");
    coord.watch("a", "/a/specs");
    probe.resolvers[0](true); // stale
    await flush();
    expect(watcher.calls).to.deep.equal([]);
    probe.resolvers[1](false);
    await flush();
    expect(watcher.calls).to.deep.equal([{ dir: "/a", recursive: false }]);
  });

  it("opens a single specs watch for two root events with a probe pending", async () => {
    const dirs = new Set<string>();
    const probe = snapshotExists(dirs);
    const { watcher, coord } = build(probe.fn);
    coord.watch("a", "/a/specs");
    await probe.settleAll();
    dirs.add("/a/specs");
    watcher.emit("/a");
    watcher.emit("/a");
    await probe.settleAll();
    expect(watcher.calls.filter((c) => c.dir === "/a/specs")).to.have.length(1);
    expect(watcher.closed.filter((d) => d === "/a")).to.have.length(1);
  });

  it("falls back without an orphan watcher when the root watcher fails with a probe pending", async () => {
    const dirs = new Set<string>();
    const probe = snapshotExists(dirs);
    const { watcher, coord, clock } = build(probe.fn);
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    await probe.settleAll();
    watcher.emit("/a");
    watcher.fail("/a");
    dirs.add("/a/specs");
    await probe.settleAll();
    expect(watcher.calls).to.deep.equal([{ dir: "/a", recursive: false }]);
    expect(watcher.closed).to.deep.equal(["/a"]);
    expect(clock.pending()).to.equal(1); // scan only
    coord.dispose();
    expect(clock.pending()).to.equal(0);
  });
});

describe("WatchCoordinator overlapping scans", () => {
  it("skips a scan tick while the previous reread of the worktree is still running", async () => {
    let calls = 0;
    let finish: () => void = () => {};
    const { watcher, coord, clock } = build(
      () => true,
      () => {
        calls++;
        return new Promise<void>((resolve) => (finish = resolve));
      },
    );
    watcher.throwOn.add("/a/specs");
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    clock.advance(6000); // three ticks
    expect(calls).to.equal(1);
    finish();
    await flush();
    clock.advance(2000);
    expect(calls).to.equal(2);
  });
});
