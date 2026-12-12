import { expect } from "chai";
import {
  COOLDOWN_BASE_MS,
  COOLDOWN_MAX_MS,
  HEARTBEAT_MS,
  REQUEST_TIMEOUT_MS,
  cooldownMs,
  createSync,
  RETIRED_LIMIT,
  isStale,
  latest,
  positionOf,
  type RefreshReason,
} from "../../src/panelSync";
import type { SpecsListResponse } from "../../src/protocol";
import { LIST_WAIT_MS, START_TIMEOUT_MS } from "../../src/worker";

// T028: the panel's sync rules without Orca: which response is stale (rev inside one epoch), when a
// request may start (one in flight + one pending, backoff after failures) and the open-race token.

/** `epoch` may be left out: a malformed answer (the type says it is always there, the wire may not). */
const snap = (rev: number, epoch?: string): SpecsListResponse =>
  ({ ...(epoch === undefined ? {} : { epoch }), rev, groups: [], truncated: false }) as SpecsListResponse;

describe("isStale: rev is compared inside one epoch only", () => {
  it("nothing shown yet: nothing is stale", () => {
    expect(isStale(null, snap(0, "a"))).to.equal(false);
  });
  it("same epoch: a lower rev is stale, an equal or higher one is not", () => {
    const shown = positionOf(snap(5, "a"));
    expect(isStale(shown, snap(4, "a"))).to.equal(true);
    expect(isStale(shown, snap(0, "a"))).to.equal(true);
    expect(isStale(shown, snap(5, "a"))).to.equal(false);
    expect(isStale(shown, snap(6, "a"))).to.equal(false);
  });
  it("another epoch is a new worker run: never stale, even with rev 0 (the Orca reaper case)", () => {
    const shown = positionOf(snap(40, "a"));
    expect(isStale(shown, snap(0, "b"))).to.equal(false);
    expect(isStale(shown, snap(39, "b"))).to.equal(false);
  });
  it("an answer without a string epoch or a finite rev is malformed: never stale, whatever is shown", () => {
    const shown = positionOf(snap(5, "a"));
    expect(isStale(shown, snap(1), [])).to.equal(false); // no epoch
    expect(isStale(shown, { ...snap(1, "a"), rev: "3" } as never)).to.equal(false);
    expect(isStale(shown, { ...snap(1, "a"), rev: Number.NEGATIVE_INFINITY })).to.equal(false);
    expect(isStale(shown, { ...snap(1, "a"), epoch: 7 } as never)).to.equal(false);
  });
  it("a malformed answer is never judged stale (the view reports it as unavailable)", () => {
    const shown = positionOf(snap(5, "a"));
    for (const bad of [null, undefined, 3, "x", {}, { rev: "9", epoch: "a" }, { rev: "3", epoch: "a" }, { rev: Number.NaN, epoch: "a" }, { rev: Number.NEGATIVE_INFINITY, epoch: "a" }]) {
      expect(isStale(shown, bad as never), String(JSON.stringify(bad))).to.equal(false);
    }
  });
});

describe("isStale: a run that was replaced stays replaced", () => {
  it("an answer of a retired epoch is stale, whatever its rev", () => {
    const shown = positionOf(snap(2, "b"));
    expect(isStale(shown, snap(99, "a"), ["a"])).to.equal(true);
    expect(isStale(shown, snap(0, "a"), ["a"])).to.equal(true);
    expect(isStale(shown, snap(0, "c"), ["a"])).to.equal(false); // a run never seen is new
  });
});

describe("latest: only the newest token is current", () => {
  it("an older open loses to a newer one, whichever answers first", () => {
    const opens = latest();
    const a = opens.begin();
    expect(opens.isCurrent(a)).to.equal(true);
    const b = opens.begin();
    expect(opens.isCurrent(a)).to.equal(false);
    expect(opens.isCurrent(b)).to.equal(true);
  });
  it("tokens are distinct", () => {
    const opens = latest();
    expect(new Set([opens.begin(), opens.begin(), opens.begin()]).size).to.equal(3);
  });
});

describe("cooldownMs: backoff after consecutive failures", () => {
  it("0 when nothing failed, then doubles from the base up to the maximum", () => {
    expect(cooldownMs(0)).to.equal(0);
    expect(cooldownMs(1)).to.equal(COOLDOWN_BASE_MS);
    expect(cooldownMs(2)).to.equal(COOLDOWN_BASE_MS * 2);
    expect(cooldownMs(3)).to.equal(COOLDOWN_BASE_MS * 4);
    expect(cooldownMs(50)).to.equal(COOLDOWN_MAX_MS);
    expect(cooldownMs(1000)).to.equal(COOLDOWN_MAX_MS);
  });
});

describe("timing constants", () => {
  it("the request limit is never below Orca's 30 s default and not above its 120 s maximum", () => {
    expect(REQUEST_TIMEOUT_MS).to.be.at.least(30_000);
    expect(REQUEST_TIMEOUT_MS).to.be.at.most(120_000);
  });
  it("and sits well above what the worker may spend before answering (list wait + cold start)", () => {
    expect(REQUEST_TIMEOUT_MS).to.be.greaterThan(5 * (LIST_WAIT_MS + START_TIMEOUT_MS));
  });
  it("the heartbeat leaves room for several beats inside Orca's 300 s idle kill, without hammering", () => {
    expect(HEARTBEAT_MS).to.be.at.most(100_000);
    expect(HEARTBEAT_MS).to.be.at.least(30_000);
  });
  it("the longest backoff is shorter than the heartbeat, so the heartbeat always gets through", () => {
    expect(COOLDOWN_MAX_MS).to.be.lessThan(HEARTBEAT_MS);
  });
});

/** A fetch the test settles by hand, in the order it asks. */
function harness(options: { cancellable?: boolean } = {}) {
  const waiting: { resolve: (r: SpecsListResponse) => void; reject: (e: unknown) => void }[] = [];
  const applied: SpecsListResponse[] = [];
  let fetches = 0;
  let fails = 0;
  let clock = 1_000_000;
  let throwSync = false;
  const timers: { at: number; fn: () => void }[] = [];
  const sync = createSync({
    fetch: () => {
      fetches++;
      if (throwSync) throw new Error("sync failure");
      return new Promise<SpecsListResponse>((resolve, reject) => waiting.push({ resolve, reject }));
    },
    apply: (r) => void applied.push(r),
    fail: () => void fails++,
    now: () => clock,
    after: (ms, fn) => {
      const timer = { at: clock + ms, fn };
      timers.push(timer);
      return () => {
        if (options.cancellable === false) return;
        const at = timers.indexOf(timer);
        if (at >= 0) timers.splice(at, 1);
      };
    },
  });
  const tick = () => new Promise<void>((r) => setImmediate(r));
  return {
    sync,
    applied,
    get fetches() {
      return fetches;
    },
    get fails() {
      return fails;
    },
    /** Moves the clock; timers that come due run, in order. */
    advance: (ms: number) => {
      clock += ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= clock).sort((a, b) => a.at - b.at)[0];
        if (!due) return;
        timers.splice(timers.indexOf(due), 1);
        due.fn();
      }
    },
    /** Runs every pending timer now, whatever its time (a timer that fires early). */
    fireAll: () => {
      for (const t of timers.splice(0)) t.fn();
    },
    get timers() {
      return timers.length;
    },
    throwSync: (on: boolean) => void (throwSync = on),
    /** Settles the oldest request still waiting. */
    answer: async (r: SpecsListResponse) => {
      waiting.shift()?.resolve(r);
      await tick();
    },
    reject: async () => {
      waiting.shift()?.reject(new Error("host error"));
      await tick();
    },
    ask: (reason: RefreshReason) => sync.refresh(reason),
    tick,
  };
}

describe("createSync: coalescing and ordering", () => {
  it("applies what the request answers", async () => {
    const h = harness();
    const done = h.ask("mount");
    await h.answer(snap(1, "a"));
    await done;
    expect(h.applied.map((r) => r.rev)).to.deep.equal([1]);
    expect(h.fetches).to.equal(1);
  });

  it("many refreshes while one is in flight make exactly one more request, which sees newer data", async () => {
    const h = harness();
    const first = h.ask("mount");
    void h.ask("changed");
    void h.ask("changed");
    void h.ask("open-error");
    expect(h.fetches).to.equal(1);
    await h.answer(snap(1, "a"));
    expect(h.fetches).to.equal(2); // the pending one starts when the first ends
    await h.answer(snap(2, "a"));
    await first;
    expect(h.fetches).to.equal(2);
    expect(h.applied.map((r) => r.rev)).to.deep.equal([1, 2]);
  });

  it("an idle sync starts a request at once, and each later refresh asks again", async () => {
    const h = harness();
    void h.ask("changed");
    await h.answer(snap(1, "a"));
    void h.ask("changed");
    await h.answer(snap(2, "a"));
    expect(h.fetches).to.equal(2);
  });

  it("a heartbeat that finds a request in flight does not queue another one", async () => {
    const h = harness();
    void h.ask("changed");
    void h.ask("heartbeat");
    void h.ask("heartbeat");
    await h.answer(snap(1, "a"));
    expect(h.fetches).to.equal(1);
  });

  it("a stale answer is dropped, and does not move the baseline back", async () => {
    const h = harness();
    void h.ask("mount");
    await h.answer(snap(5, "a"));
    void h.ask("changed");
    await h.answer(snap(3, "a"));
    void h.ask("changed");
    await h.answer(snap(5, "a"));
    void h.ask("changed");
    await h.answer(snap(4, "a"));
    expect(h.applied.map((r) => r.rev)).to.deep.equal([5, 5]);
  });

  it("an old run answering after the new one was shown is dropped (an epoch never comes back)", async () => {
    const h = harness();
    void h.ask("mount");
    await h.answer(snap(40, "a"));
    void h.ask("changed");
    await h.answer(snap(0, "b"));
    void h.ask("changed");
    await h.answer(snap(41, "a")); // a late answer of the worker that is gone
    void h.ask("changed");
    await h.answer(snap(1, "b"));
    expect(h.applied.map((r) => `${r.epoch}${r.rev}`)).to.deep.equal(["a40", "b0", "b1"]);
  });

  it("the memory of replaced runs is bounded", async () => {
    const h = harness();
    const runs = RETIRED_LIMIT + 10;
    for (let i = 0; i < runs; i++) {
      void h.ask("changed");
      await h.answer(snap(0, `run-${i}`));
    }
    expect(h.applied).to.have.length(runs);
    void h.ask("changed");
    await h.answer(snap(0, `run-${runs - 2}`)); // a recent one: still remembered, dropped
    expect(h.applied).to.have.length(runs);
    void h.ask("changed");
    await h.answer(snap(0, "run-0")); // the oldest was forgotten: it passes as a new run
    expect(h.applied).to.have.length(runs + 1);
  });

  it("a new epoch is accepted at rev 0 and becomes the baseline", async () => {
    const h = harness();
    void h.ask("mount");
    await h.answer(snap(40, "a"));
    void h.ask("heartbeat");
    await h.answer(snap(0, "b"));
    void h.ask("heartbeat");
    await h.answer(snap(7, "b"));
    void h.ask("heartbeat");
    await h.answer(snap(6, "b")); // inside the new run the guard applies again
    expect(h.applied.map((r) => `${r.epoch}${r.rev}`)).to.deep.equal(["a40", "b0", "b7"]);
  });
});

describe("createSync: failures never loop and never reject", () => {
  it("a failed request is reported once and not repeated by itself", async () => {
    const h = harness();
    const done = h.ask("mount");
    await h.reject();
    await done;
    expect(h.fails).to.equal(1);
    await h.tick();
    expect(h.fetches).to.equal(1);
  });

  it("a synchronous throw from fetch is a failure too", async () => {
    const h = harness();
    h.throwSync(true);
    await h.ask("mount");
    expect(h.fails).to.equal(1);
    expect(h.fetches).to.equal(1);
  });

  it("triggers inside the backoff are ignored; one after it asks again; the pause doubles", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject(); // failure 1: 1 s
    await h.ask("changed");
    await h.ask("heartbeat");
    expect(h.fetches).to.equal(1);
    h.advance(COOLDOWN_BASE_MS);
    void h.ask("changed");
    expect(h.fetches).to.equal(2);
    await h.reject(); // failure 2: 2 s
    h.advance(COOLDOWN_BASE_MS);
    await h.ask("changed");
    expect(h.fetches).to.equal(2);
    h.advance(COOLDOWN_BASE_MS);
    void h.ask("changed");
    expect(h.fetches).to.equal(3);
    await h.answer(snap(1, "a")); // success resets the backoff
    void h.ask("changed");
    expect(h.fetches).to.equal(4);
    await h.reject();
    h.advance(COOLDOWN_BASE_MS);
    void h.ask("changed");
    expect(h.fetches).to.equal(5);
  });

  it("a queued refresh is dropped when the request in flight fails (no loop on a dead worker)", async () => {
    const h = harness();
    void h.ask("mount");
    void h.ask("changed");
    await h.reject();
    await h.tick();
    expect(h.fetches).to.equal(1);
  });

  it("a trigger inside the backoff is owed: one re-read runs when the pause ends, not a minute later", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject(); // pause: 1 s
    await h.ask("changed");
    await h.ask("changed");
    await h.ask("open-error");
    expect(h.fetches).to.equal(1);
    expect(h.timers).to.equal(1); // one timer, however many triggers
    h.advance(COOLDOWN_BASE_MS - 1);
    expect(h.fetches).to.equal(1);
    h.advance(1);
    expect(h.fetches).to.equal(2);
    await h.answer(snap(1, "a"));
    await h.tick();
    expect(h.applied.map((r) => r.rev)).to.deep.equal([1]);
    expect(h.fetches).to.equal(2);
    expect(h.timers).to.equal(0);
  });

  it("a trigger queued behind a request that then fails is owed too", async () => {
    const h = harness();
    void h.ask("mount");
    void h.ask("changed");
    await h.reject();
    expect(h.fetches).to.equal(1);
    h.advance(COOLDOWN_BASE_MS);
    expect(h.fetches).to.equal(2);
  });

  it("nothing is owed when nobody asked: a failure alone schedules no re-read", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject();
    expect(h.timers).to.equal(0);
    h.advance(10 * COOLDOWN_MAX_MS);
    expect(h.fetches).to.equal(1);
  });

  it("a re-read that fails does not loop: it is owed again only if someone asks again", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject();
    await h.ask("changed");
    h.advance(COOLDOWN_BASE_MS);
    expect(h.fetches).to.equal(2);
    await h.reject(); // failure 2: pause 2 s, and nothing was asked meanwhile
    expect(h.timers).to.equal(0);
    h.advance(10 * COOLDOWN_MAX_MS);
    expect(h.fetches).to.equal(2);
  });

  it("a refresh that passes before the timer pays the debt: the timer goes and nothing runs twice", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject();
    await h.ask("changed");
    expect(h.timers).to.equal(1);
    void h.ask("retry"); // the person presses Retry inside the pause
    expect(h.fetches).to.equal(2);
    expect(h.timers).to.equal(0);
    await h.answer(snap(1, "a"));
    h.advance(10 * COOLDOWN_MAX_MS);
    expect(h.fetches).to.equal(2);
  });

  it("a timer that fires before the pause ends does not break the pause, and the debt is kept", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject(); // pause 1 s
    await h.ask("changed");
    h.fireAll(); // early: the clock has not moved
    expect(h.fetches).to.equal(1); // still inside the pause
    expect(h.timers).to.equal(1); // and owed again
    h.advance(COOLDOWN_BASE_MS);
    expect(h.fetches).to.equal(2);
  });

  it("dispose cancels the owed re-read", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject();
    await h.ask("changed");
    expect(h.timers).to.equal(1);
    h.sync.dispose();
    expect(h.timers).to.equal(0);
    h.advance(10 * COOLDOWN_MAX_MS);
    expect(h.fetches).to.equal(1);
  });

  it("a Retry that works inside the pause lifts it: the next event asks at once", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject(); // pause 1 s
    void h.ask("retry");
    await h.answer(snap(1, "a")); // success inside the pause
    void h.ask("changed");
    expect(h.fetches).to.equal(3);
  });

  it("a person's Retry ignores the backoff, and one made during a request is retried after its failure", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject();
    void h.ask("retry");
    expect(h.fetches).to.equal(2);
    void h.ask("retry"); // queued behind the request in flight
    await h.reject();
    expect(h.fetches).to.equal(3);
    await h.reject();
    await h.tick();
    expect(h.fetches).to.equal(3); // and no further
  });

  it("the mount request ignores a backoff left by an earlier failure", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject();
    void h.ask("mount");
    expect(h.fetches).to.equal(2);
  });
});

describe("createSync: dispose", () => {
  it("an answer that arrives after dispose is not applied, and nothing more is requested", async () => {
    const h = harness();
    void h.ask("mount");
    void h.ask("changed");
    h.sync.dispose();
    await h.answer(snap(1, "a"));
    await h.tick();
    expect(h.applied).to.deep.equal([]);
    expect(h.fetches).to.equal(1);
    await h.ask("changed");
    await h.ask("mount");
    expect(h.fetches).to.equal(1);
  });

  it("a failure after dispose is not reported", async () => {
    const h = harness();
    void h.ask("mount");
    h.sync.dispose();
    await h.reject();
    expect(h.fails).to.equal(0);
  });

  it("a throwing apply does not break the sync", async () => {
    let calls = 0;
    const sync = createSync({
      fetch: () => Promise.resolve(snap(++calls, "a")),
      apply: () => {
        throw new Error("render failed");
      },
      fail: () => undefined,
      now: () => 0,
      after: () => () => undefined,
    });
    await sync.refresh("mount");
    await sync.refresh("changed");
    expect(calls).to.equal(2);
  });
});

describe("createSync: an answer that is not a snapshot", () => {
  /** What the wire can carry that the type says it cannot. */
  const nonObjects: [string, unknown][] = [["null", null], ["undefined", undefined], ["a string", "x"], ["a number", 3], ["true", true]];

  for (const [name, value] of nonObjects) {
    it(`${name} is a failed request (reported, backed off), and refresh does not reject`, async () => {
      const h = harness();
      const done = h.ask("mount");
      await h.answer(value as never);
      await done; // never rejects
      expect(h.fails).to.equal(1);
      expect(h.applied).to.deep.equal([]);
      await h.ask("changed"); // inside the pause: owed, not asked
      expect(h.fetches).to.equal(1);
      expect(h.timers).to.equal(1);
      h.advance(COOLDOWN_BASE_MS);
      expect(h.fetches).to.equal(2);
    });
  }

  it("an answer whose properties throw is a failed request too (a hostile getter or Proxy)", async () => {
    const h = harness();
    const hostile = new Proxy({}, { get: () => { throw new Error("no"); }, has: () => { throw new Error("no"); }, getPrototypeOf: () => { throw new Error("no"); } });
    const done = h.ask("mount");
    await h.answer(hostile as never);
    await done;
    expect(h.fails).to.equal(1);
    expect(h.applied).to.deep.equal([]);
    const getter = { get rev(): number { throw new Error("no"); }, epoch: "a", groups: [], truncated: false };
    void h.ask("retry");
    await h.answer(getter as never);
    expect(h.fails).to.equal(2);
  });

  it("valid, malformed, valid: the malformed one is shown (the view reports it) and does not retire the real epoch", async () => {
    const h = harness();
    const malformed = { rev: 2, groups: [] } as unknown as SpecsListResponse; // no epoch
    for (const answer of [snap(1, "A"), malformed, snap(3, "A"), snap(4, "A")]) {
      void h.ask("changed");
      await h.answer(answer);
    }
    expect(h.applied.map((r) => `${r.epoch}${r.rev}`)).to.deep.equal(["A1", "undefined2", "A3", "A4"]);
    expect(h.fails).to.equal(0);
  });

  it("a malformed answer does not move the baseline: a stale one of the real epoch is still dropped after it", async () => {
    const h = harness();
    const malformed = { epoch: "A", rev: Number.NaN, groups: [] } as unknown as SpecsListResponse;
    for (const answer of [snap(5, "A"), malformed, snap(3, "A"), snap(6, "A")]) {
      void h.ask("changed");
      await h.answer(answer);
    }
    expect(h.applied.map((r) => r.rev)).to.deep.equal([5, Number.NaN, 6]);
  });

  it("a malformed answer before anything valid does not seed a baseline either", async () => {
    const h = harness();
    for (const answer of [{ rev: 9, groups: [] } as unknown as SpecsListResponse, snap(1, "A"), snap(0, "B")]) {
      void h.ask("changed");
      await h.answer(answer);
    }
    expect(h.applied).to.have.length(3);
  });
});

describe("createSync: epochs that were replaced", () => {
  it("answers of the same epoch with rev 1, 2, 3, 4 are all accepted (an epoch is retired only when another replaces it)", async () => {
    const h = harness();
    for (const rev of [1, 2, 3, 4]) {
      void h.ask("changed");
      await h.answer(snap(rev, "A"));
    }
    expect(h.applied.map((r) => r.rev)).to.deep.equal([1, 2, 3, 4]);
  });

  it("A, B, C and then a late A: A was replaced two runs ago and is still remembered", async () => {
    const h = harness();
    for (const epoch of ["A", "B", "C", "A"]) {
      void h.ask("changed");
      await h.answer(snap(1, epoch));
    }
    expect(h.applied.map((r) => r.epoch)).to.deep.equal(["A", "B", "C"]);
  });

  it("the retired limit leaves room for more than the previous run", () => {
    expect(RETIRED_LIMIT).to.be.at.least(4);
  });
});

describe("createSync: the owed re-read", () => {
  it("a retry that pays the debt leaves the sync able to owe again: the next trigger inside the pause is owed", async () => {
    const h = harness();
    void h.ask("mount");
    await h.reject(); // pause 1 s
    await h.ask("changed");
    expect(h.timers).to.equal(1);
    void h.ask("retry"); // pays the debt (the timer goes) ...
    expect(h.timers).to.equal(0);
    await h.reject(); // ... and fails: pause 2 s
    await h.ask("changed");
    expect(h.timers).to.equal(1);
    h.advance(2 * COOLDOWN_BASE_MS);
    expect(h.fetches).to.equal(3);
  });

  it("a timer that fires while a request is in flight queues behind it: no request runs in parallel", async () => {
    const h = harness({ cancellable: false });
    void h.ask("mount");
    await h.reject(); // pause 1 s
    await h.ask("changed"); // owed: a timer
    void h.ask("retry"); // a request starts (its cancel of the timer does nothing in this fake)
    expect(h.fetches).to.equal(2);
    h.fireAll(); // the timer fires anyway, with the request in flight
    expect(h.fetches).to.equal(2); // not in parallel
    await h.answer(snap(1, "A"));
    await h.tick();
    expect(h.fetches).to.equal(3); // it ran after, once, so the change that was owed is read
    await h.answer(snap(2, "A"));
    expect(h.applied.map((r) => r.rev)).to.deep.equal([1, 2]);
  });
});
