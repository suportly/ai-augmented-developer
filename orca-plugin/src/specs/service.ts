import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { SpecRow, SpecsListResponse, WorktreeGroup } from "../protocol";
import type { FileSystem } from "../vendor/io/filesystem";
import type { DirExists, HostPort, Watcher } from "./ports";
import { resolveScope } from "./scope";
import type { Scope, ScopeWorktree } from "./scope";
import { buildWorktreeSnapshot, capResponse, markCurrent } from "./snapshot";
import { WatchCoordinator } from "./watch";
import type { Clock } from "./watch";

/** Workspace-relative root of the specs (ADR-7), the directory each worktree watcher observes. */
const SPECS_ROOT = "specs";

/** A `dirExists` probe slower than this counts as a failed probe (a hung network mount). */
export const DIR_EXISTS_TIMEOUT_MS = 2000;

/** A `workspace.readContext` + `workspace.list` round trip slower than this counts as unresolvable. */
export const HOST_TIMEOUT_MS = 10_000;

/** A worktree read slower than this is given up on: the previous rows stay. */
export const READ_TIMEOUT_MS = 10_000;

/** Ceiling for a serialized `specs.list` response; Orca rejects answers over 1 MiB. */
export const MAX_RESPONSE_BYTES = 900 * 1024;

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** True only for a real directory (a symlink is not followed, like `NodeFileSystem`). Read-only. */
export const nodeDirExists: DirExists = async (dirPath) => {
  try {
    return (await lstat(dirPath)).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Rejects when `promise` has not settled within `ms` (by `clock`); the timer is cleared as soon
 * as it settles either way. A result that arrives after the limit is discarded, never unhandled.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, clock: Clock): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: unknown;
    promise.then(
      (value) => {
        clock.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clock.clearTimeout(timer);
        reject(error);
      },
    );
    timer = clock.setTimeout(() => reject(new Error("timed out")), ms);
  });
}

export interface SpecsServiceDeps {
  host: HostPort;
  fs: FileSystem;
  watcher: Watcher;
  /** Timers for the watch coordinator and the `dirExists` time limit. Default: real timers. */
  clock?: Clock;
  /** Directory probe for the coordinator. Default: `nodeDirExists`. */
  dirExists?: DirExists;
}

interface WorktreeState {
  info: ScopeWorktree;
  rows: SpecRow[];
  /** Rereads started so far; each takes the next number. */
  started: number;
  /** Number of the newest reread applied; an older one that settles later is dropped. */
  applied: number;
}

/**
 * Keeps the spec rows of every local worktree of the focused project, up to date by watcher
 * and by Orca's `workspace.*` events. Read-only; never logs; never throws to its callers.
 *
 * Reconciliation (ADR-6): on each event the set of worktrees is rebuilt from `workspace.list`
 * (`resolveScope`); the payload of the event is not read. New worktrees are read and watched,
 * missing ones are dropped and their watcher closed, the rest are left alone. Events run one
 * at a time, in arrival order.
 *
 * Extension points: T020 handles `workspace.changed` in `handleHostEvent` (`sync` already
 * takes the project-switch flag); T021 computes `rev` and notifies in `changed()`.
 */
export class SpecsService {
  private readonly host: HostPort;
  private readonly fs: FileSystem;
  private readonly coordinator: WatchCoordinator;
  private states = new Map<string, WorktreeState>();
  private scope: Scope = { worktrees: [], truncated: false };
  private queue: Promise<void> = Promise.resolve();
  private disposed = false;
  private readonly clock: Clock;
  /** Reads in flight (initial, watcher-driven and forced); `settled()` waits for them. */
  private readonly reads = new Set<Promise<void>>();
  /** Pending time limits (handle -> its timeout callback), so `dispose()` can release them. */
  private readonly limits = new Map<unknown, () => void>();
  private readonly limitClock: Clock;

  constructor(deps: SpecsServiceDeps) {
    this.host = deps.host;
    this.fs = deps.fs;
    const clock = deps.clock ?? realClock;
    this.clock = clock;
    this.limitClock = {
      setTimeout: (fn, ms) => {
        const handle = clock.setTimeout(() => {
          this.limits.delete(handle);
          fn();
        }, ms);
        this.limits.set(handle, fn);
        return handle;
      },
      clearTimeout: (handle) => {
        this.limits.delete(handle);
        clock.clearTimeout(handle);
      },
    };
    const dirExists = deps.dirExists ?? nodeDirExists;
    this.coordinator = new WatchCoordinator(
      deps.watcher,
      (worktreeId) => this.refreshWorktree(worktreeId),
      clock,
      () => {}, // errors are contained, never logged (no content in logs: Art. VI)
      (dirPath) => {
        const result = dirExists(dirPath);
        if (typeof result === "boolean") return result;
        return withTimeout(Promise.resolve(result), DIR_EXISTS_TIMEOUT_MS, this.limitClock);
      },
    );
  }

  /**
   * Resolves the initial scope and watches each local worktree. Resolves once the scope is
   * applied; the disk reads continue in the background (`settled()` waits for them).
   */
  start(): Promise<void> {
    return this.enqueue(() => this.sync(true));
  }

  /**
   * Orca `workspace.*` events. Resolves when the event was applied; never rejects. The payload
   * is deliberately not read: it is not trusted, `workspace.list` decides.
   */
  handleHostEvent(name: string, _payload?: unknown): Promise<void> {
    switch (name) {
      case "workspace.created":
      case "workspace.removed":
        return this.enqueue(() => this.sync(false));
      case "workspace.changed":
        // T020: focus moved. Call `this.enqueue(() => this.sync(true))` (project switch allowed).
        return Promise.resolve();
      default:
        return Promise.resolve();
    }
  }

  /** Current `specs.list` answer: groups in host order, current feature marked, size capped. */
  list(): SpecsListResponse {
    const groups: WorktreeGroup[] = this.scope.worktrees.map((wt) => ({
      workspaceId: wt.id,
      name: wt.name,
      branch: wt.branch ?? "",
      current: false,
      remote: wt.remote,
      specs: this.states.get(wt.id)?.rows ?? [],
    }));
    // `rev` is fixed at 0 until T021.
    return capResponse(
      { rev: 0, groups: markCurrent(groups, this.scope), truncated: this.scope.truncated },
      MAX_RESPONSE_BYTES,
    );
  }

  /** Resolves when the queued events are applied and no read is in flight. */
  async settled(): Promise<void> {
    await this.queue;
    while (this.reads.size > 0) await Promise.allSettled([...this.reads]);
  }

  /** Absolute path of a known local worktree, for the worker's own use (never for a DTO). */
  pathOf(workspaceId: string): string | undefined {
    const state = this.states.get(workspaceId);
    return state && !state.info.remote ? state.info.path : undefined;
  }

  /**
   * Rereads one worktree (the worker's `onStale`). Ignores an unknown or remote id and does
   * nothing once disposed. Never rejects; a failed or too slow read keeps the previous rows.
   */
  refreshWorktree(workspaceId: string): Promise<void> {
    const read = this.read(workspaceId);
    this.reads.add(read);
    void read.then(() => this.reads.delete(read));
    return read;
  }

  /** The scan fallback of the watchers only runs while a panel is subscribed. */
  setSubscribed(subscribed: boolean): void {
    this.coordinator.setSubscribed(subscribed);
  }

  /** Closes every watcher and timer. Later events and late reads do nothing. */
  dispose(): void {
    this.disposed = true;
    this.coordinator.dispose();
    this.states.clear();
    // Release the pending time limits: each rejects its wait, so nothing stays hung.
    const pending = [...this.limits];
    this.limits.clear();
    for (const [handle, fire] of pending) {
      this.clock.clearTimeout(handle);
      try {
        fire();
      } catch {
        // contained
      }
    }
  }

  /** Runs tasks one after the other, in arrival order; a failing task never blocks the next. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task).catch(() => {});
    this.queue = run;
    return run;
  }

  /**
   * Rebuilds the worktree set from the host. An unresolvable scope (host failure, nothing
   * focused) keeps the current state instead of wiping it. Unless `allowProjectSwitch`, a scope
   * of another project than the one shown is ignored: the focus moved, which only
   * `workspace.changed` (T020) may act on.
   */
  private async sync(allowProjectSwitch: boolean): Promise<void> {
    if (this.disposed) return;
    let next: Scope;
    try {
      next = await withTimeout(resolveScope(this.host), HOST_TIMEOUT_MS, this.limitClock);
    } catch {
      return; // the host did not answer in time (or the service was disposed): unresolvable
    }
    if (this.disposed || next.projectId === undefined) return;
    const shown = this.scope.projectId;
    if (!allowProjectSwitch && shown !== undefined && next.projectId !== shown) return;
    this.reconcile(next);
  }

  /** Applies `next`. New worktrees are watched and read in the background, off the queue. */
  private reconcile(next: Scope): void {
    const wanted = new Set(next.worktrees.map((wt) => wt.id));
    for (const id of [...this.states.keys()]) {
      if (wanted.has(id)) continue;
      this.states.delete(id);
      this.coordinator.unwatch(id);
    }
    for (const wt of next.worktrees) {
      if (this.states.has(wt.id)) continue;
      this.states.set(wt.id, { info: wt, rows: [], started: 0, applied: 0 });
      if (wt.remote) continue; // never read from this disk, never observed
      this.coordinator.watch(wt.id, join(wt.path, SPECS_ROOT));
      void this.refreshWorktree(wt.id);
    }
    this.scope = next;
    this.changed();
  }

  /**
   * Rereads one worktree. Concurrent rereads can settle out of order (a slow disk, or a
   * forced reread of the coordinator): the newest started one wins, an older result is dropped,
   * and so is the result of a worktree dropped or a service disposed meanwhile. A failed or
   * timed out read keeps the previous rows.
   */
  private async read(worktreeId: string): Promise<void> {
    const state = this.states.get(worktreeId);
    if (this.disposed || !state || state.info.remote) return;
    const generation = ++state.started;
    let rows: SpecRow[];
    try {
      rows = await withTimeout(
        buildWorktreeSnapshot(this.fs, { name: state.info.name, fsPath: state.info.path }),
        READ_TIMEOUT_MS,
        this.limitClock,
      );
    } catch {
      return;
    }
    if (this.disposed || this.states.get(worktreeId) !== state || generation < state.applied) {
      return;
    }
    state.applied = generation;
    state.rows = rows;
    this.changed();
  }

  /** The snapshot may have changed: every mutation of `scope` or of a state's rows ends here. */
  private changed(): void {
    // T021: compare with the last published snapshot, bump `rev`, notify `onChanged`.
  }
}
