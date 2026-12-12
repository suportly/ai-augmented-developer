// The panel's clock and one-shot timer, in a module of their own (T028). Two reasons: the test kit
// waits on `setTimeout` itself, so `panel.test.tsx` swaps these two instead of faking the globals, and
// `panel.tsx` keeps exporting only what Orca reads (`default` and `setup`).

export const timers = {
  /** Runs `fn` once after `ms`; returns what cancels it (safe to call again, or after it ran). */
  after(ms: number, fn: () => void): () => void {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
  /**
   * Milliseconds on a clock that only goes forward: the backoff compares two readings, and a wall
   * clock set back (sleep, NTP, the person) would stretch a pause, or a set forward end it early.
   * `performance.now()` where the guest has it; the wall clock otherwise.
   */
  now(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
  }
}
