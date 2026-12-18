import { randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { SpecRow, SpecsListResponse, TaskRow, WorktreeGroup } from "../protocol";
import type { FileSystem } from "../vendor/io/filesystem";
import type { DirExists, HostPort, Watcher } from "./ports";
import { resolveScope } from "./scope";
import type { Scope, ScopeWorktree } from "./scope";
import {
  MAX_BRANCH_CHARS,
  MAX_NAME_CHARS,
  attachTasks,
  buildWorktreeSnapshot,
  capResponse,
  fitTasks,
  markCurrent,
  parseOpenSpecs,
  shortBranch,
  tasksSig,
  truncate,
} from "./snapshot";
import { WatchCoordinator } from "./watch";
import type { Clock } from "./watch";

/** Workspace-relative root of the specs (ADR-7), the directory each worktree watcher observes. */
const SPECS_ROOT = "specs";

/** A `dirExists` probe slower than this counts as a failed probe (a hung network mount). */
export const DIR_EXISTS_TIMEOUT_MS = 2000;

/** A `workspace.readContext` + `workspace.list` round trip slower than this counts as unresolvable. */
export const HOST_TIMEOUT_MS = 10_000;

/** A `sync` that timed out is repeated once after this delay (the event that triggered it is lost). */
export const SYNC_RETRY_MS = 5000;

/** A worktree read slower than this is given up on: the previous rows stay. */
export const READ_TIMEOUT_MS = 10_000;

/** Ceiling for a serialized `specs.list` response; Orca rejects answers over 1 MiB. */
export const MAX_RESPONSE_BYTES = 900 * 1024;

/** Ceiling for the tasks part of one `specs.list` response (ADR-3); the rest of the cap is for rows. */
export const MAX_TASKS_BYTES = 256 * 1024;

/**
 * `name` and `branch` come from the host and have no natural bound; cut like the spec rows. An
 * over-long branch loses a leading `refs/heads/` first (the order of `shortBranch`), so the cut
 * value still equals the truncated `SpecRow.branch` that `markCurrent` compares it with.
 */
function limitNames(scope: Scope): Scope {
  return {
    ...scope,
    worktrees: scope.worktrees.map((wt) => {
      const limited: ScopeWorktree = { ...wt, name: truncate(wt.name, MAX_NAME_CHARS) };
      if (wt.branch !== undefined) {
        limited.branch =
          wt.branch.length > MAX_BRANCH_CHARS
            ? truncate(shortBranch(wt.branch), MAX_BRANCH_CHARS)
            : wt.branch;
      }
      return limited;
    }),
  };
}

/** Runs an observer callback; a throw or a rejection never escapes. */
function notify(call: () => unknown): void {
  try {
    const out = call();
    if (out && typeof (out as PromiseLike<unknown>).then === "function") {
      (out as PromiseLike<unknown>).then(undefined, () => {});
    }
  } catch {
    // contained
  }
}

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

/** What `withTimeout` rejects with; the service tells it apart to report a `*_timeout` code. */
export class TimeoutError extends Error {
  constructor() {
    super("timed out");
    this.name = "TimeoutError";
  }
}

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
    timer = clock.setTimeout(() => reject(new TimeoutError()), ms);
  });
}

/** The errno token (`EACCES`) of an error, else undefined. Never the message: it carries paths. */
function errnoCode(err: unknown): string | undefined {
  try {
    const code = (err as { code?: unknown } | null | undefined)?.code;
    return typeof code === "string" && /^E[A-Z0-9]{1,11}$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

/** What `onError` hears: a code and the workspace id (an id, not a path); never a message. */
export interface ServiceErrorInfo {
  /** An errno token (`EACCES`) or a fixed code: `read_failed`, `read_timeout`, `sync_timeout`, `watch_failed`. */
  code: string;
  /** Id of the workspace whose read or watcher failed; absent for a scope-wide failure. */
  worktree?: string;
}

/** What `onScan` hears after a worktree read was applied: counts over every known worktree. */
export interface ScanInfo {
  worktrees: number;
  specs: number;
  /** Rows that carry a `parseError` (an unreadable or unparseable spec). */
  failed: number;
}

export interface SpecsServiceDeps {
  host: HostPort;
  fs: FileSystem;
  watcher: Watcher;
  /** Timers for the watch coordinator and the `dirExists` time limit. Default: real timers. */
  clock?: Clock;
  /** Directory probe for the coordinator. Default: `nodeDirExists`. */
  dirExists?: DirExists;
  /** Identity of this run (`SpecsListResponse.epoch`). Default: random, fresh per service. */
  epoch?: string;
  /**
   * Called when the visible snapshot changed, with the new `rev`. A hint only (ADR-4): the
   * panel calls `specs.list` for the data. A throwing or rejecting callback is contained.
   */
  onChanged?: (event: { rev: number }) => void;
  /**
   * Called when a read, a sync or a watcher fails, with a code only (see `ServiceErrorInfo`),
   * only when a worktree starts failing with a code it was not already failing with (a persistent
   * failure is reported once; after a clean read it is reported again). Never receives a message or a path (Art. VI). A throwing
   * or rejecting callback is contained.
   */
  onError?: (info: ServiceErrorInfo) => void;
  /** Called once per applied worktree read, with counts only. Contained like `onError`. */
  onScan?: (info: ScanInfo) => void;
  /** Ceiling of a serialized `specs.list` answer. Default: `MAX_RESPONSE_BYTES`. Tests only. */
  maxResponseBytes?: number;
  /** Ceiling of the tasks part of an answer. Default: `MAX_TASKS_BYTES`. Tests only. */
  maxTasksBytes?: number;
}

interface WorktreeState {
  info: ScopeWorktree;
  rows: SpecRow[];
  /** Cut tasks of each spec (by `specDirName`) of the last applied read; a spec without tasks has no entry. */
  tasks: Map<string, TaskRow[]>;
  /**
   * `tasksSig` of each entry of `tasks`, computed once when the read is applied (never in
   * `changed()`), so the snapshot key sees a status change the `done/total` counters do not.
   */
  taskSigs: Map<string, string>;
  /** Rereads started so far; each takes the next number. */
  started: number;
  /** Number of the newest reread applied; an older one that settles later is dropped. */
  applied: number;
  /** Codes the last read failed with, already reported: a persistent failure is told once. */
  failing: Set<string>;
}

/**
 * Keeps the spec rows of every local worktree of the focused project, up to date by watcher
 * and by Orca's `workspace.*` events. Read-only; never logs (it reports codes and counts to
 * `onError` / `onScan`, and the worker decides what to write); never throws to its callers.
 *
 * Reconciliation (ADR-6): on each event the set of worktrees is rebuilt from `workspace.list`
 * (`resolveScope`); the payload of the event is not read. New worktrees are read and watched,
 * missing ones are dropped and their watcher closed, the rest are left alone. Events run one
 * at a time, in arrival order.
 *
 * `rev` only moves when the visible snapshot differs from the last published one (compared
 * structurally in `changed()`, which every mutation of the scope or of the rows calls); each
 * move notifies `onChanged` once. `workspace.changed` (focus) re-syncs with project switching.
 */
export class SpecsService {
  private readonly host: HostPort;
  private readonly fs: FileSystem;
  private readonly coordinator: WatchCoordinator;
  private states = new Map<string, WorktreeState>();
  private scope: Scope = { worktrees: [], truncated: false };
  private queue: Promise<void> = Promise.resolve();
  private disposed = false;
  /** The last sync timed out and was reported: not told again until one succeeds. */
  private syncFailing = false;
  private readonly clock: Clock;
  /** Reads in flight (initial, watcher-driven and forced); `settled()` waits for them. */
  private readonly reads = new Set<Promise<void>>();
  /** Pending time limits (handle -> its timeout callback), so `dispose()` can release them. */
  private readonly limits = new Map<unknown, () => void>();
  private readonly limitClock: Clock;
  private readonly onChanged: ((event: { rev: number }) => void) | undefined;
  private readonly onError: ((info: ServiceErrorInfo) => void) | undefined;
  private readonly onScan: ((info: ScanInfo) => void) | undefined;
  private readonly maxResponseBytes: number;
  private readonly maxTasksBytes: number;
  /** Monotonic: bumped only when the visible snapshot differs from the last one published. */
  private rev = 0;
  /**
   * Identity of this run. `rev` restarts at 0 in every activation (a reload, or Orca killing the
   * idle worker and the next request starting it again), so a panel that outlives the worker can
   * only tell the new counter from an old one by this value. Random: nothing to read from it.
   */
  private readonly epoch: string;
  /** Stable JSON of the last published snapshot (without `rev`); the empty one at first. */
  private lastKey: string;

  constructor(deps: SpecsServiceDeps) {
    this.host = deps.host;
    this.fs = deps.fs;
    this.epoch = deps.epoch ?? randomUUID();
    this.onChanged = deps.onChanged;
    this.onError = deps.onError;
    this.onScan = deps.onScan;
    this.maxResponseBytes = deps.maxResponseBytes ?? MAX_RESPONSE_BYTES;
    this.maxTasksBytes = deps.maxTasksBytes ?? MAX_TASKS_BYTES;
    this.lastKey = this.snapshotKey();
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
      // The coordinator tells a watcher failure once, then falls back to scanning.
      (worktreeId, error) => this.report(errnoCode(error) ?? "watch_failed", worktreeId),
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
        // The focus moved: the only event that may switch the shown project.
        return this.enqueue(() => this.sync(true));
      default:
        return Promise.resolve();
    }
  }

  /**
   * Current `specs.list` answer: groups in host order, current feature marked, size capped.
   * `open` is the panel's untrusted request (`SpecsListRequest.open`): the rows it names, and
   * only existing rows of local worktrees, carry their tasks (cut per spec); anything else in it
   * is ignored and it never throws. Without a usable `open` the answer has no `tasks`. Reads
   * the stored state only: no disk access, and the `rev` does not depend on `open`.
   */
  list(open?: unknown): SpecsListResponse {
    const groups: WorktreeGroup[] = this.scope.worktrees.map((wt) => ({
      workspaceId: wt.id,
      name: wt.name,
      branch: wt.branch ?? "",
      current: false,
      remote: wt.remote,
      specs: this.states.get(wt.id)?.rows ?? [],
    }));
    const marked = markCurrent(groups, this.scope);
    const withTasks = attachTasks(marked, parseOpenSpecs(open), (id, dir) => this.states.get(id)?.tasks.get(dir));
    const response: SpecsListResponse = {
      epoch: this.epoch,
      rev: this.rev,
      groups: withTasks,
      truncated: this.scope.truncated,
    };
    // The tasks are fitted to what the rows leave free first, so they never make the cap cut a
    // spec; the cap is the last step, so it holds for the response as sent.
    return capResponse(fitTasks(response, this.maxResponseBytes, this.maxTasksBytes), this.maxResponseBytes);
  }

  /** Resolves when the queued events are applied and no read is in flight. */
  async settled(): Promise<void> {
    await this.queue;
    while (this.reads.size > 0) await Promise.allSettled([...this.reads]);
  }

  /**
   * Waits for the queued events and the reads in flight, at most `ms` (by the service clock;
   * `dispose()` releases the wait). Never rejects: on timeout the caller answers with what it has.
   * Unlike `settled()` (tests), this is meant for production callers such as the worker's
   * first `specs.list`.
   */
  async whenReady(ms: number): Promise<void> {
    if (this.disposed) return;
    try {
      await withTimeout(this.settled(), ms, this.limitClock);
    } catch {
      // timed out or disposed: answer with the current snapshot
    }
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
    // `read` never rejects by design; the catch is a net so a surprise cannot strand `reads`.
    const read = this.read(workspaceId).catch(() => {});
    this.reads.add(read);
    void read.finally(() => this.reads.delete(read));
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
   * `workspace.changed` may act on. A sync that times out is repeated once after
   * `SYNC_RETRY_MS`, with the same permission: its event would otherwise be lost.
   */
  private async sync(allowProjectSwitch: boolean, retry = true): Promise<void> {
    if (this.disposed) return;
    let next: Scope;
    try {
      next = await withTimeout(resolveScope(this.host), HOST_TIMEOUT_MS, this.limitClock);
    } catch (err) {
      // The host did not answer in time (or the service was disposed): unresolvable.
      if (err instanceof TimeoutError && !this.syncFailing) {
        this.syncFailing = true;
        this.report("sync_timeout"); // silent once disposed
      }
      if (retry && !this.disposed) {
        // Dispose fires this callback too; `sync` returns at once when disposed.
        this.limitClock.setTimeout(() => {
          void this.enqueue(() => this.sync(allowProjectSwitch, false));
        }, SYNC_RETRY_MS);
      }
      return;
    }
    if (this.disposed) return;
    this.syncFailing = false;
    // Worktrees that left the host go whatever the focus (a removed worktree can have had it).
    if (next.listedIds) this.prune(new Set(next.listedIds));
    if (next.projectId === undefined) return;
    const shown = this.scope.projectId;
    if (!allowProjectSwitch && shown !== undefined && next.projectId !== shown) return;
    this.reconcile(next);
  }

  /** Drops the worktrees (group and watcher) whose id is not in `listed`, the complete host list. */
  private prune(listed: Set<string>): void {
    let dropped = false;
    for (const id of [...this.states.keys()]) {
      if (listed.has(id)) continue;
      this.states.delete(id);
      this.coordinator.unwatch(id);
      dropped = true;
    }
    if (!dropped) return;
    this.scope = { ...this.scope, worktrees: this.scope.worktrees.filter((wt) => listed.has(wt.id)) };
    this.changed();
  }

  /**
   * Applies `next`. New worktrees are watched and read in the background, off the queue. A
   * worktree whose id stayed but whose path or host changed is rebound: its watcher closes, a
   * new one opens on the new path and the rows are read again (the old rows were of another dir).
   *
   * Known window (accepted): the coordinator opens its watcher asynchronously (it probes
   * `specs` first) while the first read starts at once, so a change that lands after the read
   * listed the files but before the handle opens is seen only on the next event or scan.
   */
  private reconcile(next: Scope): void {
    const wanted = new Map(next.worktrees.map((wt) => [wt.id, wt]));
    for (const [id, state] of [...this.states]) {
      const wt = wanted.get(id);
      if (wt && wt.path === state.info.path && wt.remote === state.info.remote) continue;
      this.states.delete(id);
      this.coordinator.unwatch(id);
    }
    for (const wt of next.worktrees) {
      if (this.states.has(wt.id)) continue;
      this.states.set(wt.id, {
        info: wt,
        rows: [],
        tasks: new Map(),
        taskSigs: new Map(),
        started: 0,
        applied: 0,
        failing: new Set(),
      });
      if (wt.remote) continue; // never read from this disk, never observed
      this.coordinator.watch(wt.id, join(wt.path, SPECS_ROOT));
      void this.refreshWorktree(wt.id);
    }
    this.scope = limitNames(next);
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
    // The codes this read failed with: a worktree of broken files is one report, not many.
    const codes = new Set<string>();
    let rows: SpecRow[] | undefined;
    let tasks = new Map<string, TaskRow[]>();
    try {
      ({ rows, tasks } = await withTimeout(
        buildWorktreeSnapshot(this.fs, { name: state.info.name, fsPath: state.info.path }, (code) =>
          codes.add(code),
        ),
        READ_TIMEOUT_MS,
        this.limitClock,
      ));
    } catch (err) {
      codes.add(err instanceof TimeoutError ? "read_timeout" : (errnoCode(err) ?? "read_failed"));
    }
    // Told once while it persists (a scan fallback rereads every 2 s); a clean read forgets
    // the codes, so a new failure is told again.
    if (this.states.get(worktreeId) === state && generation >= state.applied) {
      for (const code of codes) if (!state.failing.has(code)) this.report(code, worktreeId);
      state.failing = codes;
    }
    if (rows === undefined) return;
    if (this.disposed || this.states.get(worktreeId) !== state || generation < state.applied) {
      return;
    }
    state.applied = generation;
    state.rows = rows;
    state.tasks = tasks;
    state.taskSigs = new Map([...tasks].map(([dir, list]) => [dir, tasksSig(list)]));
    this.changed();
    this.reportScan();
  }

  /** Tells `onError` a code (never a message), contained: it can neither throw nor reject. */
  private report(code: string, worktree?: string): void {
    if (this.disposed) return;
    notify(() => this.onError?.(worktree === undefined ? { code } : { code, worktree }));
  }

  private reportScan(): void {
    if (!this.onScan) return;
    let specs = 0;
    let failed = 0;
    for (const state of this.states.values()) {
      specs += state.rows.length;
      failed += state.rows.filter((r) => r.parseError !== undefined).length;
    }
    const info: ScanInfo = { worktrees: this.states.size, specs, failed };
    notify(() => this.onScan?.(info));
  }

  /** The snapshot may have changed: every mutation of `scope` or of a state's rows ends here. */
  private changed(): void {
    if (this.disposed) return;
    try {
      const key = this.snapshotKey();
      if (key === this.lastKey) return; // same visible snapshot: no bump, no notice
      this.lastKey = key;
      this.rev += 1;
      const result: unknown = this.onChanged?.({ rev: this.rev });
      // An async callback that rejects must not become an unhandled rejection.
      if (result && typeof (result as PromiseLike<unknown>).then === "function") {
        (result as PromiseLike<unknown>).then(undefined, () => {});
      }
    } catch {
      // contained: a failing notice never breaks a read or the event queue
    }
  }

  /** What `list()` would answer, without `rev`, as a stable string for structural comparison. */
  private snapshotKey(): string {
    const { groups, truncated } = this.list();
    // The tasks are not in `list()` yet; their signatures (already computed) stand in for them,
    // for every spec: the service does not know which ones a panel has open.
    const sigs = this.scope.worktrees.map((wt) => [...(this.states.get(wt.id)?.taskSigs ?? [])]);
    return JSON.stringify({ groups, truncated, sigs });
  }
}
