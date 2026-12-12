import { dirname } from "path";
import type { DirExists, Watcher, WatchHandle } from "./ports";

export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export const DEBOUNCE_MS = 250;
export const SCAN_INTERVAL_MS = 2000;
/** While in scan fallback, try to re-open the watcher every Nth scan (10 s). */
export const RESUME_EVERY_SCANS = 5;
/** Scan ticks skipped in a row because a reread is in flight, before forcing one. */
export const MAX_SKIPPED_TICKS = 5;

interface WatchState {
  id: string;
  specsDir: string;
  rootDir: string;
  handle?: WatchHandle;
  mode: "specs" | "root" | "fallback";
  scan?: unknown;
  /** A root probe is pending. */
  switching: boolean;
  /** A root event arrived while a probe was pending; its snapshot may be stale. */
  dirty: boolean;
  /**
   * Async rereads started and not yet settled; scan ticks skip while > 0. A
   * reread that never settles would block the scan forever, so after
   * MAX_SKIPPED_TICKS skipped ticks in a row a new one is forced: `inFlight` is
   * reset to 0 and `epoch` advances, so the discarded rereads no longer count
   * when (if ever) they settle.
   */
  inFlight: number;
  /** Invalidates the rereads counted in `inFlight` when a stuck one is discarded. */
  epoch: number;
  /** Scan ticks skipped in a row because of `inFlight`. */
  skipped: number;
  /** Scans since the state entered the fallback (drives the resume policy). */
  ticks: number;
  /** A re-open probe is pending (at most one at a time). */
  reopening: boolean;
}

/**
 * Groups watcher events per worktree; rereads once DEBOUNCE_MS after the last.
 * If the watcher fails, rereads by scan every SCAN_INTERVAL_MS while subscribed,
 * and tries to re-open the watcher every RESUME_EVERY_SCANS scans.
 */
export class WatchCoordinator {
  private states = new Map<string, WatchState>();
  private timers = new Map<string, unknown>();
  private subscribed = false;
  private disposed = false;

  constructor(
    private readonly watcher: Watcher,
    private readonly onReread: (worktreeId: string) => void | Promise<void>,
    private readonly clock: Clock = realClock,
    private readonly onError?: (worktreeId: string, error: unknown) => void | Promise<void>,
    private readonly dirExists?: DirExists,
  ) {}

  /**
   * Watches `specsDir` (`<worktree>/specs`); replaces the previous watch for the
   * worktree. If `specsDir` is missing, watches the worktree root without
   * recursion until `specs` appears.
   *
   * Hardening policies (all best-effort, nothing here escapes to the caller of a
   * watcher callback; failures go to `onError`):
   * - A watcher callback that throws (a coordinator or clock bug) is reported and
   *   the worktree falls back to scanning.
   * - After falling back, every RESUME_EVERY_SCANS scans (while subscribed) the
   *   watcher is re-opened with the same flow as this method (specs exists:
   *   recursive; otherwise the root). On success the scan stops; on failure the
   *   scan continues, silently and without stacking timers.
   * - A scan tick is skipped while an async reread is in flight; after
   *   MAX_SKIPPED_TICKS skips in a row a new reread is forced and the stuck one
   *   is discarded (not counted again when it settles).
   * - With `dirExists`, a `specs` directory deleted after being observed sends the
   *   watch back to the root (no recursion), checked once per debounced burst or
   *   on a watcher error; it returns to the recursive watch when `specs`
   *   reappears. Without `dirExists` the specs watch is kept.
   *
   * Known limits (accepted): a `dirExists` probe that never settles keeps
   * `reopening` set, which stops the resume attempts of that worktree; a never
   * settling probe elsewhere (initial, root, burst check) leaves its callback
   * pending and nothing else; a forced reread (policy above) can overlap the
   * discarded one, so `onReread` must tolerate concurrent calls.
   */
  watch(worktreeId: string, specsDir: string): void {
    if (this.disposed) throw new Error("WatchCoordinator is disposed");
    const previous = this.states.get(worktreeId);
    if (previous) this.release(previous);
    const state: WatchState = {
      id: worktreeId,
      specsDir,
      rootDir: dirname(specsDir),
      mode: "specs",
      switching: false,
      dirty: false,
      inFlight: 0,
      epoch: 0,
      skipped: 0,
      ticks: 0,
      reopening: false,
    };
    this.states.set(worktreeId, state);
    this.exists(specsDir, (found) => {
      if (!this.isCurrent(state)) return;
      if (found) this.open(state, specsDir, "specs");
      else {
        this.open(state, state.rootDir, "root");
        // specs may have appeared between the probe and the root watch opening.
        if (state.mode === "root") this.probeRoot(state);
      }
    });
  }

  /**
   * Stops watching one worktree: closes its handle, cancels its scan and any pending debounce.
   * Late events of the closed handle are ignored. A no-op for an unknown id.
   */
  unwatch(worktreeId: string): void {
    const state = this.states.get(worktreeId);
    if (!state) return;
    this.release(state);
    this.states.delete(worktreeId);
    const timer = this.timers.get(worktreeId);
    if (timer !== undefined) this.clock.clearTimeout(timer);
    this.timers.delete(worktreeId);
  }

  /** Scan fallback runs only while a panel is subscribed. */
  setSubscribed(subscribed: boolean): void {
    this.subscribed = subscribed;
    for (const state of this.states.values()) {
      if (subscribed) this.startScan(state);
      else this.stopScan(state);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) this.clock.clearTimeout(timer);
    this.timers.clear();
    for (const state of this.states.values()) this.release(state);
    this.states.clear();
  }

  private isCurrent(state: WatchState): boolean {
    return !this.disposed && this.states.get(state.id) === state;
  }

  /**
   * Opens the watcher. A synchronous failure goes to `fail` (reported, scan),
   * unless `quiet` (a resume attempt, already in fallback): then it just returns
   * false. Callbacks never throw into the watcher's handler.
   */
  private open(state: WatchState, dir: string, mode: "specs" | "root", quiet = false): boolean {
    let handle: WatchHandle;
    try {
      handle = this.watcher.watch(
        dir,
        () => {
          // Ignore late events from a replaced, failed or disposed watcher.
          if (state.handle !== handle) return;
          try {
            this.onEvent(state);
          } catch (error) {
            this.failSafely(state, error);
          }
        },
        (error) => {
          if (state.handle !== handle) return;
          const observingSpecs = state.mode === "specs";
          this.failSafely(state, error);
          // The recursive watch may have died because specs was deleted.
          if (observingSpecs) this.reopenSafely(state, true);
        },
        { recursive: mode === "specs" },
      );
    } catch (error) {
      if (!quiet) this.fail(state, error);
      return false;
    }
    state.handle = handle;
    state.mode = mode;
    return true;
  }

  /** `fail` for use inside watcher callbacks: nothing may escape. */
  private failSafely(state: WatchState, error: unknown): void {
    try {
      this.fail(state, error);
    } catch (secondary) {
      this.report(state.id, secondary);
    }
  }

  private onEvent(state: WatchState): void {
    if (state.mode === "specs") return this.schedule(state.id);
    // Root watch: only the appearance of specs matters.
    if (state.switching) {
      state.dirty = true; // the pending probe may predate this event: re-probe after it
      return;
    }
    this.probeRoot(state);
  }

  private probeRoot(state: WatchState): void {
    state.switching = true;
    state.dirty = false;
    this.exists(state.specsDir, (found) => {
      state.switching = false;
      if (!this.isCurrent(state) || state.mode !== "root") return;
      if (!found) {
        if (state.dirty) this.probeRoot(state);
        return;
      }
      this.closeHandle(state);
      this.open(state, state.specsDir, "specs");
      this.schedule(state.id);
    });
  }

  private fail(state: WatchState, error: unknown): void {
    this.closeHandle(state);
    if (state.mode !== "fallback") state.ticks = 0;
    state.mode = "fallback";
    this.report(state.id, error);
    this.startScan(state);
  }

  private startScan(state: WatchState): void {
    if (!this.subscribed || this.disposed || state.mode !== "fallback") return;
    if (state.scan !== undefined || !this.isCurrent(state)) return;
    state.scan = this.clock.setTimeout(() => {
      state.scan = undefined;
      if (!this.isCurrent(state) || !this.subscribed) return;
      state.ticks++;
      // Resume first; the reread below covers a synchronous resume, `reopen`
      // schedules its own for an asynchronous one (the probe may take a while).
      if (state.ticks % RESUME_EVERY_SCANS === 0) this.reopenSafely(state, false);
      if (state.inFlight === 0) {
        state.skipped = 0;
        this.reread(state.id);
      } else if (++state.skipped > MAX_SKIPPED_TICKS) {
        // Stuck reread: discard it (its settling will not touch the counter).
        state.skipped = 0;
        state.inFlight = 0;
        state.epoch++;
        this.reread(state.id);
      }
      this.startScan(state);
    }, SCAN_INTERVAL_MS);
  }

  private reopenSafely(state: WatchState, onlyIfMissing: boolean): void {
    try {
      this.reopen(state, onlyIfMissing);
    } catch (error) {
      this.report(state.id, error);
    }
  }

  /**
   * From the fallback, re-opens the watcher with the flow of `watch()`. With
   * `onlyIfMissing` (after an error of the recursive watch) it acts only when
   * `specs` is gone, going to the root. A failing attempt, or a failing probe
   * (unknown state), stays in fallback. A successful open schedules a reread:
   * changes between the fallback reread and the open would otherwise be missed.
   */
  private reopen(state: WatchState, onlyIfMissing: boolean): void {
    if (state.reopening || !this.isCurrent(state)) return;
    state.reopening = true;
    this.exists(
      state.specsDir,
      (found) => {
        state.reopening = false;
        if (!this.isCurrent(state) || state.mode !== "fallback") return;
        if (found && onlyIfMissing) return;
        const mode = found ? "specs" : "root";
        if (!this.open(state, found ? state.specsDir : state.rootDir, mode, true)) return;
        this.stopScan(state);
        this.schedule(state.id);
        if (!found) this.probeRoot(state); // specs may have appeared meanwhile
      },
      () => {
        state.reopening = false; // probe failed: "specs is gone" is not known
      },
    );
  }

  /** After a debounced burst in the specs watch: did `specs` disappear? */
  private checkSpecsGone(state: WatchState): void {
    if (!this.dirExists) return;
    const handle = state.handle;
    this.exists(
      state.specsDir,
      (found) => {
        if (found || !this.isCurrent(state) || state.mode !== "specs" || state.handle !== handle) {
          return;
        }
        this.closeHandle(state);
        if (this.open(state, state.rootDir, "root")) this.probeRoot(state);
      },
      true,
    );
  }

  private stopScan(state: WatchState): void {
    if (state.scan === undefined) return;
    this.clock.clearTimeout(state.scan);
    state.scan = undefined;
  }

  /** Closes the handle and cancels the scan; the state is dropped by the caller. */
  private release(state: WatchState): void {
    this.closeHandle(state);
    this.stopScan(state);
  }

  private closeHandle(state: WatchState): void {
    const handle = state.handle;
    state.handle = undefined;
    try {
      handle?.close();
    } catch {
      // A failing close must not stop the others from closing.
    }
  }

  /**
   * Runs `then` at most once. A failing probe counts as `onFailure` (default
   * "not found"); a function is called instead of `then` (state unknown).
   */
  private exists(
    path: string,
    then: (found: boolean) => void,
    onFailure: boolean | (() => void) = false,
  ): void {
    const failed = () => (typeof onFailure === "function" ? onFailure() : then(onFailure));
    if (!this.dirExists) return then(true);
    let result: boolean | Promise<boolean>;
    try {
      result = this.dirExists(path);
    } catch {
      return failed();
    }
    if (typeof result === "boolean") return then(result);
    Promise.resolve(result)
      .then(then, failed)
      .catch(() => {});
  }

  private schedule(worktreeId: string): void {
    if (this.disposed) return;
    const pending = this.timers.get(worktreeId);
    if (pending !== undefined) this.clock.clearTimeout(pending);
    this.timers.set(
      worktreeId,
      this.clock.setTimeout(() => {
        this.timers.delete(worktreeId);
        if (this.disposed) return;
        const state = this.states.get(worktreeId);
        if (state?.mode === "specs") this.checkSpecsGone(state);
        this.reread(worktreeId);
      }, DEBOUNCE_MS),
    );
  }

  private reread(worktreeId: string): void {
    // A failing reread must never escape the timer (uncaught/unhandled).
    try {
      const result = this.onReread(worktreeId);
      if (!result) return; // synchronous: already settled
      const state = this.states.get(worktreeId);
      const epoch = state?.epoch;
      if (state) state.inFlight++;
      Promise.resolve(result)
        .catch((error) => this.report(worktreeId, error))
        .finally(() => {
          if (state && state.epoch === epoch) state.inFlight--;
        });
    } catch (error) {
      this.report(worktreeId, error);
    }
  }

  /** Best-effort: onError may throw or reject without affecting the coordinator. */
  private report(worktreeId: string, error: unknown): void {
    try {
      Promise.resolve(this.onError?.(worktreeId, error)).catch(() => {});
    } catch {
      // swallowed
    }
  }
}
