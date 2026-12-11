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
  /** Rereads started and not yet settled; scan ticks skip while > 0. */
  inFlight: number;
}

/**
 * Groups watcher events per worktree; rereads once DEBOUNCE_MS after the last.
 * If the watcher fails, rereads by scan every SCAN_INTERVAL_MS while subscribed.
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
   * recursion until `specs` appears. A `specs` directory deleted afterwards does
   * NOT send the watch back to the root (outside ADR-8; candidate for T018).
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

  private open(state: WatchState, dir: string, mode: "specs" | "root"): void {
    let handle: WatchHandle;
    try {
      handle = this.watcher.watch(
        dir,
        () => {
          // Ignore late events from a replaced, failed or disposed watcher.
          if (state.handle === handle) this.onEvent(state);
        },
        (error) => {
          if (state.handle === handle) this.fail(state, error);
        },
        { recursive: mode === "specs" },
      );
    } catch (error) {
      this.fail(state, error);
      return;
    }
    state.handle = handle;
    state.mode = mode;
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
      if (state.inFlight === 0) this.reread(state.id);
      this.startScan(state);
    }, SCAN_INTERVAL_MS);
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

  /** Runs `then` at most once; a failing probe counts as "not found". */
  private exists(path: string, then: (found: boolean) => void): void {
    if (!this.dirExists) return then(true);
    let result: boolean | Promise<boolean>;
    try {
      result = this.dirExists(path);
    } catch {
      return then(false);
    }
    if (typeof result === "boolean") return then(result);
    Promise.resolve(result)
      .then(then, () => then(false))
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
      if (state) state.inFlight++;
      Promise.resolve(result)
        .catch((error) => this.report(worktreeId, error))
        .finally(() => {
          if (state) state.inFlight--;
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
