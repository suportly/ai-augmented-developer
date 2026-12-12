import { expect } from "chai";
import { mock } from "node:test";
import { timers } from "../../src/panelTimers";

// T028: the panel's real timer and clock (the kit swaps them, so these are what runs in Orca).

describe("panelTimers.after", () => {
  afterEach(() => mock.timers.reset());

  it("runs the function once, after the delay and not before", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    let ran = 0;
    timers.after(500, () => void ran++);
    mock.timers.tick(499);
    expect(ran).to.equal(0);
    mock.timers.tick(1);
    expect(ran).to.equal(1);
    mock.timers.tick(10_000);
    expect(ran).to.equal(1);
  });

  it("returns a cancel: the function never runs, and cancelling again or after it ran is harmless", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    let ran = 0;
    const cancel = timers.after(500, () => void ran++);
    cancel();
    cancel();
    mock.timers.tick(10_000);
    expect(ran).to.equal(0);
    const late = timers.after(100, () => void ran++);
    mock.timers.tick(100);
    late();
    expect(ran).to.equal(1);
  });

  it("each timer is its own: cancelling one leaves the other", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const ran: string[] = [];
    const first = timers.after(100, () => void ran.push("first"));
    timers.after(100, () => void ran.push("second"));
    first();
    mock.timers.tick(100);
    expect(ran).to.deep.equal(["second"]);
  });
});

describe("panelTimers.now", () => {
  afterEach(() => mock.timers.reset());

  it("is a monotonic clock: a wall clock that jumps back does not move it back", () => {
    const before = timers.now();
    mock.timers.enable({ apis: ["Date"], now: 0 }); // the wall clock jumps to 1970
    expect(Date.now()).to.equal(0);
    expect(timers.now()).to.be.at.least(before);
  });

  it("never goes back between two reads", () => {
    let last = timers.now();
    for (let i = 0; i < 1000; i++) {
      const now = timers.now();
      expect(now).to.be.at.least(last);
      last = now;
    }
  });

  it("falls back to the wall clock where there is no performance clock", () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, "performance");
    Object.defineProperty(globalThis, "performance", { value: undefined, configurable: true });
    try {
      mock.timers.enable({ apis: ["Date"], now: 12_345 });
      expect(timers.now()).to.equal(12_345);
    } finally {
      if (real) Object.defineProperty(globalThis, "performance", real);
    }
  });
});
