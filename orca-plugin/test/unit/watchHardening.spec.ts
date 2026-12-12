import { expect } from "chai";
import {
  MAX_SKIPPED_TICKS,
  RESUME_EVERY_SCANS,
  SCAN_INTERVAL_MS,
  WatchCoordinator,
} from "../../src/specs/watch";
import type { Clock } from "../../src/specs/watch";
import type { WatchHandle, WatchOptions, Watcher } from "../../src/specs/ports";

class FakeClock implements Clock {
  now = 0;
  throwing: Error | undefined;
  private next = 1;
  private timers = new Map<number, { at: number; fn: () => void }>();
  setTimeout = (fn: () => void, ms: number): number => {
    if (this.throwing) throw this.throwing;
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
    this.active.set(dir, { onEvent, onError });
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
    withDirExists?: boolean;
    onReread?: (id: string) => void | Promise<void>;
    onError?: (id: string, err: unknown) => void | Promise<void>;
    dirExists?: (path: string) => boolean | Promise<boolean>;
  } = {},
) {
  const clock = new FakeClock();
  const watcher = new FakeWatcher();
  const dirs = new Set(opts.dirs ?? []);
  const rereads: string[] = [];
  const errors: Array<[string, unknown]> = [];
  const coord = new WatchCoordinator(
    watcher,
    (id) => {
      rereads.push(id);
      return opts.onReread?.(id);
    },
    clock,
    (id, err) => {
      errors.push([id, err]);
      return opts.onError?.(id, err);
    },
    opts.withDirExists === false ? undefined : (opts.dirExists ?? ((path) => dirs.has(path))),
  );
  return { clock, watcher, dirs, rereads, errors, coord };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const specsCalls = (w: FakeWatcher, dir: string) => w.calls.filter((c) => c.dir === dir);

describe("WatchCoordinator hardening (T035): callbacks never escape", () => {
  it("(a) a throwing clock inside the event callback goes to onError and falls back", () => {
    const { clock, watcher, rereads, errors, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.watch("wt1", "/wt1/specs");
    const boom = new Error("clock down");
    clock.throwing = boom;
    expect(() => watcher.emit("/wt1/specs")).to.not.throw();
    expect(errors).to.deep.equal([["wt1", boom]]);
    expect(watcher.closed).to.deep.equal(["/wt1/specs"]);
    // the worktree is in fallback: it scans once the clock works again
    clock.throwing = undefined;
    coord.setSubscribed(true);
    clock.advance(SCAN_INTERVAL_MS);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("(a) a throwing clock while handling a watcher error does not escape either", () => {
    const { clock, watcher, errors, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    const original = new Error("EMFILE");
    const boom = new Error("clock down");
    clock.throwing = boom; // fail() cannot arm the scan timer
    expect(() => watcher.fail("/wt1/specs", original)).to.not.throw();
    expect(errors.map((e) => e[1])).to.deep.equal([original, boom]);
  });
});

describe("WatchCoordinator hardening (T035): resuming the watcher", () => {
  it("(b) re-opens the recursive watcher every RESUME_EVERY_SCANS scans and stops scanning", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs"); // specs created and removed fast: watch threw
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    watcher.throwOn.delete("/wt1/specs"); // the platform works again
    clock.advance(SCAN_INTERVAL_MS * (RESUME_EVERY_SCANS - 1));
    expect(specsCalls(watcher, "/wt1/specs")).to.have.length(1); // no retry yet
    expect(rereads).to.have.length(RESUME_EVERY_SCANS - 1);
    clock.advance(SCAN_INTERVAL_MS); // the Nth scan
    expect(specsCalls(watcher, "/wt1/specs")).to.have.length(2);
    expect(watcher.calls[watcher.calls.length - 1]).to.deep.equal({
      dir: "/wt1/specs",
      recursive: true,
    });
    expect(rereads).to.have.length(RESUME_EVERY_SCANS); // catches up on the tick
    clock.advance(250); // plus one debounced reread closing the window before the watcher
    expect(rereads).to.have.length(RESUME_EVERY_SCANS + 1);
    expect(clock.pending()).to.equal(0); // scan stopped
    clock.advance(SCAN_INTERVAL_MS * 20);
    expect(rereads).to.have.length(RESUME_EVERY_SCANS + 1);
    // events drive rereads again
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(rereads).to.have.length(RESUME_EVERY_SCANS + 2);
  });

  it("(b) a retry that fails again keeps scanning, without stacking timers or reports", () => {
    const { clock, watcher, rereads, errors, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS * 2);
    expect(specsCalls(watcher, "/wt1/specs")).to.have.length(3); // initial + 2 retries
    expect(rereads).to.have.length(RESUME_EVERY_SCANS * 2);
    expect(clock.pending()).to.equal(1);
    expect(errors).to.have.length(1); // only the original failure is reported
  });

  it("(b) resumes on the worktree root when specs is gone at retry time", () => {
    const { clock, watcher, dirs, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    dirs.delete("/wt1/specs"); // removed after the failed watch
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    expect(watcher.calls[watcher.calls.length - 1]).to.deep.equal({
      dir: "/wt1",
      recursive: false,
    });
    clock.advance(250); // reread scheduled by the resume
    expect(rereads).to.have.length(RESUME_EVERY_SCANS + 1);
    expect(clock.pending()).to.equal(0);
    // specs comes back: the root event switches to the recursive watch
    dirs.add("/wt1/specs");
    watcher.throwOn.delete("/wt1/specs");
    watcher.emit("/wt1");
    expect(watcher.calls[watcher.calls.length - 1]).to.deep.equal({
      dir: "/wt1/specs",
      recursive: true,
    });
    clock.advance(250);
    expect(rereads).to.have.length(RESUME_EVERY_SCANS + 2);
  });

  it("(b) a resumed watcher that fails again goes back to scanning and counts from zero", () => {
    const { clock, watcher, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    watcher.throwOn.delete("/wt1/specs");
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS); // resumed
    clock.advance(250); // debounced reread of the resume
    watcher.fail("/wt1/specs"); // flaps right away
    expect(clock.pending()).to.equal(1);
    const before = specsCalls(watcher, "/wt1/specs").length;
    clock.advance(SCAN_INTERVAL_MS * (RESUME_EVERY_SCANS - 1));
    expect(specsCalls(watcher, "/wt1/specs")).to.have.length(before);
    clock.advance(SCAN_INTERVAL_MS);
    expect(specsCalls(watcher, "/wt1/specs")).to.have.length(before + 1);
  });
});

describe("WatchCoordinator hardening (T035): resume with an async probe", () => {
  /** dirExists answered by hand, in call order; the answer is always "specs exists". */
  function manual() {
    const resolvers: Array<(found: boolean) => void> = [];
    const dirExists = (): Promise<boolean> =>
      new Promise<boolean>((resolve) => resolvers.push(resolve));
    return { resolvers, dirExists };
  }

  it("(b) never stacks re-open probes while one is still pending", async () => {
    const probe = manual();
    const { clock, watcher, coord } = setup({ dirExists: probe.dirExists });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    probe.resolvers[0](true); // initial probe -> open throws -> fallback
    await flush();
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS * 3); // the retry probe never answers
    expect(probe.resolvers).to.have.length(2); // initial + a single retry
    probe.resolvers[1](true); // the retry fails (still throws); a later one may start
    await flush();
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    expect(probe.resolvers).to.have.length(3);
  });

  it("(b) a watcher that fails again is retried only after a full RESUME_EVERY_SCANS", async () => {
    const probe = manual();
    const { clock, watcher, coord } = setup({ dirExists: probe.dirExists });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    probe.resolvers[0](true);
    await flush();
    watcher.throwOn.delete("/wt1/specs");
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS); // retry probe starts at scan N
    clock.advance(SCAN_INTERVAL_MS); // the probe answers late, at scan N + 1
    probe.resolvers[1](true);
    await flush();
    expect(watcher.active.has("/wt1/specs")).to.equal(true); // resumed
    watcher.fail("/wt1/specs"); // flaps; also starts the "was specs removed?" probe
    expect(probe.resolvers).to.have.length(3);
    probe.resolvers[2](true); // specs exists: stay in fallback
    await flush();
    clock.advance(SCAN_INTERVAL_MS * (RESUME_EVERY_SCANS - 1));
    expect(probe.resolvers).to.have.length(3); // a full N scans must pass first
    clock.advance(SCAN_INTERVAL_MS);
    expect(probe.resolvers).to.have.length(4);
  });
});

describe("WatchCoordinator hardening (T035): stuck rereads", () => {
  it("(c) fires a new reread after MAX_SKIPPED_TICKS skipped ticks in a row", () => {
    let calls = 0;
    const { clock, watcher, coord } = setup({
      dirs: ["/a/specs"],
      onReread: () => {
        calls++;
        return new Promise<void>(() => {}); // never settles
      },
    });
    watcher.throwOn.add("/a/specs");
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    clock.advance(SCAN_INTERVAL_MS * (1 + MAX_SKIPPED_TICKS));
    expect(calls).to.equal(1);
    clock.advance(SCAN_INTERVAL_MS);
    expect(calls).to.equal(2);
  });

  it("(c) discards the stuck reread: the forced one settling frees the next tick", async () => {
    let calls = 0;
    const { clock, watcher, coord } = setup({
      dirs: ["/a/specs"],
      onReread: () => {
        calls++;
        return calls === 1 ? new Promise<void>(() => {}) : Promise.resolve();
      },
    });
    watcher.throwOn.add("/a/specs");
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    clock.advance(SCAN_INTERVAL_MS * (2 + MAX_SKIPPED_TICKS));
    expect(calls).to.equal(2); // forced, and it settled
    await flush();
    clock.advance(SCAN_INTERVAL_MS);
    expect(calls).to.equal(3); // not blocked by the first, discarded one
  });

  it("(c) a reread that settles normally resets the skip count", async () => {
    let calls = 0;
    let finish: () => void = () => {};
    const { clock, watcher, coord } = setup({
      dirs: ["/a/specs"],
      onReread: () => {
        calls++;
        return new Promise<void>((resolve) => (finish = resolve));
      },
    });
    watcher.throwOn.add("/a/specs");
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    clock.advance(SCAN_INTERVAL_MS * MAX_SKIPPED_TICKS); // 1 reread + (N-1) skipped
    finish();
    await flush();
    clock.advance(SCAN_INTERVAL_MS); // reread #2 (inFlight is 0)
    expect(calls).to.equal(2);
    clock.advance(SCAN_INTERVAL_MS * MAX_SKIPPED_TICKS); // N skipped, not yet forced
    expect(calls).to.equal(2);
    clock.advance(SCAN_INTERVAL_MS);
    expect(calls).to.equal(3);
  });
});

describe("WatchCoordinator hardening (T035): late settling of a discarded reread", () => {
  it("(c) a discarded reread settling late does not free the tick of the forced one", async () => {
    const pending: Array<() => void> = [];
    const { clock, watcher, coord } = setup({
      dirs: ["/a/specs"],
      onReread: () => new Promise<void>((resolve) => pending.push(resolve)),
    });
    watcher.throwOn.add("/a/specs");
    coord.setSubscribed(true);
    coord.watch("a", "/a/specs");
    clock.advance(SCAN_INTERVAL_MS * (2 + MAX_SKIPPED_TICKS));
    expect(pending).to.have.length(2); // the stuck one and the forced one
    pending[0](); // the discarded one finally settles
    await flush();
    clock.advance(SCAN_INTERVAL_MS); // the forced reread is still running: skip
    expect(pending).to.have.length(2);
    pending[1]();
    await flush();
    clock.advance(SCAN_INTERVAL_MS);
    expect(pending).to.have.length(3);
  });
});

describe("WatchCoordinator hardening (T035): specs deleted after being observed", () => {
  it("(d) goes back to the root without recursion and re-opens recursion when specs reappears", () => {
    const { clock, watcher, dirs, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.watch("wt1", "/wt1/specs");
    dirs.delete("/wt1/specs");
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(watcher.closed).to.deep.equal(["/wt1/specs"]);
    expect(watcher.calls[1]).to.deep.equal({ dir: "/wt1", recursive: false });
    expect(rereads).to.deep.equal(["wt1"]); // the UI learns that specs is gone
    watcher.emit("/wt1"); // unrelated root event: nothing
    expect(watcher.calls).to.have.length(2);
    dirs.add("/wt1/specs");
    watcher.emit("/wt1");
    expect(watcher.calls[2]).to.deep.equal({ dir: "/wt1/specs", recursive: true });
    expect(watcher.closed).to.deep.equal(["/wt1/specs", "/wt1"]);
    clock.advance(250);
    expect(rereads).to.deep.equal(["wt1", "wt1"]);
  });

  it("(d) re-checks right after opening the root when specs reappeared in between", () => {
    const { clock, watcher, dirs, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.watch("wt1", "/wt1/specs");
    dirs.delete("/wt1/specs");
    const opened = watcher.watch.bind(watcher);
    watcher.watch = (dir, onEvent, onError, options) => {
      if (dir === "/wt1") dirs.add("/wt1/specs"); // recreated while the root watch opens
      return opened(dir, onEvent, onError, options);
    };
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(watcher.calls.map((c) => [c.dir, c.recursive])).to.deep.equal([
      ["/wt1/specs", true],
      ["/wt1", false],
      ["/wt1/specs", true],
    ]);
  });

  it("(d) does the same when the recursive watcher reports an error and specs is gone", () => {
    const { clock, watcher, dirs, errors, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    dirs.delete("/wt1/specs");
    const boom = new Error("ENOENT");
    watcher.fail("/wt1/specs", boom);
    expect(errors).to.deep.equal([["wt1", boom]]);
    expect(watcher.calls[1]).to.deep.equal({ dir: "/wt1", recursive: false });
    clock.advance(250); // the debounced reread of the switch
    expect(clock.pending()).to.equal(0); // no scan: the root watch is live
    dirs.add("/wt1/specs");
    watcher.emit("/wt1");
    expect(watcher.calls[2]).to.deep.equal({ dir: "/wt1/specs", recursive: true });
  });

  it("(d) an error while specs still exists keeps the scan fallback", () => {
    const { clock, watcher, rereads, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    watcher.fail("/wt1/specs");
    expect(watcher.calls).to.have.length(1);
    clock.advance(SCAN_INTERVAL_MS);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("(d) a failing existence probe does not drop the recursive watch", () => {
    let broken = false;
    const { clock, watcher, rereads, coord } = setup({
      dirExists: (path) => {
        if (broken) throw new Error("EIO");
        return path === "/wt1/specs";
      },
    });
    coord.watch("wt1", "/wt1/specs");
    broken = true;
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(watcher.calls).to.have.length(1);
    expect(watcher.closed).to.deep.equal([]);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("(d) works with an async existence probe", async () => {
    const dirs = new Set(["/wt1/specs"]);
    const { clock, watcher, coord } = setup({ dirExists: async (p) => dirs.has(p) });
    coord.watch("wt1", "/wt1/specs");
    await flush();
    dirs.delete("/wt1/specs");
    watcher.emit("/wt1/specs");
    clock.advance(250);
    await flush();
    expect(watcher.calls[1]).to.deep.equal({ dir: "/wt1", recursive: false });
  });

  it("(d) without dirExists the specs watch is kept (current behaviour)", () => {
    const { clock, watcher, rereads, coord } = setup({ withDirExists: false });
    coord.watch("wt1", "/wt1/specs");
    watcher.emit("/wt1/specs");
    clock.advance(250);
    expect(watcher.calls).to.deep.equal([{ dir: "/wt1/specs", recursive: true }]);
    expect(rereads).to.deep.equal(["wt1"]);
  });
});

describe("WatchCoordinator hardening (T035): dispose and async rejections", () => {
  it("(e) dispose closes every handle even when some close() throw", () => {
    const { watcher, coord } = setup({ dirs: ["/a/specs", "/b/specs", "/c/specs"] });
    coord.watch("a", "/a/specs");
    coord.watch("b", "/b/specs");
    coord.watch("c", "/c/specs");
    watcher.closeThrows.add("/a/specs");
    watcher.closeThrows.add("/b/specs");
    expect(() => coord.dispose()).to.not.throw();
    expect(watcher.closed).to.have.members(["/a/specs", "/b/specs", "/c/specs"]);
  });

  it("(e) an async onError that rejects raises no unhandledRejection", async () => {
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
      clock.advance(250);
      watcher.fail("/a/specs");
      await flush();
      await flush();
      expect(leaked).to.deep.equal([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("(e) an onReread that returns a rejection raises no unhandledRejection and reaches onError", async () => {
    const leaked: unknown[] = [];
    const listener = (reason: unknown) => void leaked.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const boom = new Error("reread rejected");
      const { clock, watcher, errors, coord } = setup({
        dirs: ["/a/specs"],
        onReread: () => Promise.reject(boom),
      });
      coord.watch("a", "/a/specs");
      watcher.emit("/a/specs");
      clock.advance(250);
      await flush();
      await flush();
      expect(errors).to.deep.equal([["a", boom]]);
      expect(leaked).to.deep.equal([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });
});

describe("WatchCoordinator hardening (T035): review follow-ups", () => {
  function manual() {
    const resolvers: Array<(found: boolean) => void> = [];
    const rejecters: Array<(e: Error) => void> = [];
    const dirExists = (): Promise<boolean> =>
      new Promise<boolean>((resolve, reject) => {
        resolvers.push(resolve);
        rejecters.push(reject);
      });
    return { resolvers, rejecters, dirExists };
  }

  it("a throwing probe at the periodic re-open stays in fallback and keeps scanning", () => {
    let broken = false;
    const { clock, watcher, rereads, coord } = setup({
      dirExists: () => {
        if (broken) throw new Error("EIO");
        return true;
      },
    });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    watcher.throwOn.clear();
    broken = true;
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    expect(watcher.calls).to.deep.equal([{ dir: "/wt1/specs", recursive: true }]); // no open
    expect(clock.pending()).to.equal(1); // the scan goes on, a single timer
    expect(rereads).to.have.length(RESUME_EVERY_SCANS);
    broken = false; // the next attempt works
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    expect(watcher.calls[watcher.calls.length - 1]).to.deep.equal({
      dir: "/wt1/specs",
      recursive: true,
    });
  });

  it("a rejecting probe at the periodic re-open stays in fallback and frees the next attempt", async () => {
    const probe = manual();
    const { clock, watcher, coord } = setup({ dirExists: probe.dirExists });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    probe.resolvers[0](true);
    await flush();
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    probe.rejecters[1](new Error("EIO"));
    await flush();
    expect(watcher.calls).to.have.length(1);
    expect(clock.pending()).to.equal(1);
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    expect(probe.resolvers).to.have.length(3); // reopening was released
  });

  it("a throwing probe after an error of the recursive watcher keeps the scan fallback", () => {
    let broken = false;
    const { clock, watcher, rereads, coord } = setup({
      dirExists: () => {
        if (broken) throw new Error("EIO");
        return true;
      },
    });
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    broken = true;
    watcher.fail("/wt1/specs");
    expect(watcher.calls).to.have.length(1); // the root was not opened
    clock.advance(SCAN_INTERVAL_MS);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("an async resume schedules a reread, closing the window before the watcher opened", async () => {
    const probe = manual();
    const { clock, watcher, rereads, coord } = setup({ dirExists: probe.dirExists });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    probe.resolvers[0](true);
    await flush();
    watcher.throwOn.clear();
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS); // probe pending; the tick already reread
    const before = rereads.length;
    probe.resolvers[1](true);
    await flush();
    expect(watcher.active.has("/wt1/specs")).to.equal(true);
    clock.advance(250);
    expect(rereads.length - before).to.equal(1);
  });

  it("dispose during a pending re-open opens no handle and leaves no timer", async () => {
    const probe = manual();
    const { clock, watcher, coord } = setup({ dirExists: probe.dirExists });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    probe.resolvers[0](true);
    await flush();
    watcher.throwOn.clear();
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    coord.dispose();
    probe.resolvers[1](true);
    await flush();
    expect(watcher.calls).to.have.length(1);
    expect(clock.pending()).to.equal(0);
  });

  it("a replacement during a pending re-open discards the old answer", async () => {
    const probe = manual();
    const { clock, watcher, coord } = setup({ dirExists: probe.dirExists });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    probe.resolvers[0](true);
    await flush();
    watcher.throwOn.clear();
    clock.advance(SCAN_INTERVAL_MS * RESUME_EVERY_SCANS);
    coord.watch("wt1", "/wt1/specs"); // replaces the state
    probe.resolvers[1](true); // old re-open answers: must be dropped
    await flush();
    expect(watcher.calls).to.have.length(1);
    probe.resolvers[2](true); // the new initial probe
    await flush();
    expect(watcher.calls).to.have.length(2);
    expect(clock.pending()).to.equal(0);
  });

  it("an error of the root watcher falls back once, without re-opening in a loop", () => {
    const { clock, watcher, rereads, errors, coord } = setup();
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    const boom = new Error("EMFILE");
    watcher.fail("/wt1", boom);
    expect(errors).to.deep.equal([["wt1", boom]]);
    expect(watcher.calls).to.deep.equal([{ dir: "/wt1", recursive: false }]);
    clock.advance(SCAN_INTERVAL_MS);
    expect(rereads).to.deep.equal(["wt1"]);
  });

  it("a throwing clock while re-opening the watcher is reported, not thrown", () => {
    const { clock, watcher, errors, coord } = setup({ dirs: ["/wt1/specs"] });
    watcher.throwOn.add("/wt1/specs");
    coord.setSubscribed(true);
    coord.watch("wt1", "/wt1/specs");
    watcher.throwOn.clear();
    clock.advance(SCAN_INTERVAL_MS * (RESUME_EVERY_SCANS - 1));
    const boom = new Error("clock down");
    clock.throwing = boom; // schedule() after the successful re-open throws
    expect(() => clock.advance(SCAN_INTERVAL_MS)).to.not.throw();
    expect(errors.map((e) => e[1])).to.include(boom);
  });

  it("a throwing clock while re-opening after a watcher error is reported, not thrown", () => {
    const { clock, watcher, dirs, errors, coord } = setup({ dirs: ["/wt1/specs"] });
    coord.watch("wt1", "/wt1/specs");
    dirs.delete("/wt1/specs");
    const boom = new Error("clock down");
    clock.throwing = boom; // fail() cannot arm the scan; then the root re-open cannot schedule
    expect(() => watcher.fail("/wt1/specs", new Error("ENOENT"))).to.not.throw();
    expect(errors.map((e) => e[1])).to.include(boom);
  });
});
