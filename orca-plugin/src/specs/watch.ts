import type { Watcher, WatchHandle } from "./ports";

export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export const DEBOUNCE_MS = 250;

/** Groups watcher events per worktree; rereads once DEBOUNCE_MS after the last. */
export class WatchCoordinator {
  private handles = new Map<string, WatchHandle>();
  private timers = new Map<string, unknown>();
  private disposed = false;

  constructor(
    private readonly watcher: Watcher,
    private readonly onReread: (worktreeId: string) => void | Promise<void>,
    private readonly clock: Clock = realClock,
    private readonly onError?: (worktreeId: string, error: unknown) => void,
  ) {}

  /** Watching an already-watched worktree replaces the previous watch. */
  watch(worktreeId: string, dir: string): void {
    if (this.disposed) throw new Error("WatchCoordinator is disposed");
    this.handles.get(worktreeId)?.close();
    const handle: WatchHandle = this.watcher.watch(dir, () => {
      // Ignore late events from a replaced or disposed watcher.
      if (this.handles.get(worktreeId) === handle) this.schedule(worktreeId);
    });
    this.handles.set(worktreeId, handle);
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) this.clock.clearTimeout(timer);
    this.timers.clear();
    for (const handle of this.handles.values()) handle.close();
    this.handles.clear();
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
    const fail = (error: unknown): void => {
      try {
        this.onError?.(worktreeId, error);
      } catch {
        // onError is best-effort; swallow so the debounce keeps working.
      }
    };
    try {
      Promise.resolve(this.onReread(worktreeId)).catch(fail);
    } catch (error) {
      fail(error);
    }
  }
}
