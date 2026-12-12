// Panel <-> worker synchronisation (T028). Pure: no `orca` import, no timers, no I/O. The panel gives
// it a `fetch` (the `specs.list` request), an `apply` (store the snapshot) and a clock, and it decides
// WHEN to ask (coalescing, backoff) and WHAT to keep (the stale-response guard).

import type { SpecsListResponse } from "./protocol";

/** Heartbeat: Orca kills a worker with no IPC for 300 s (T022 note 4); a `specs.list` every minute keeps it alive. */
export const HEARTBEAT_MS = 60_000;

/**
 * Time limit of the panel's `plugin.request`. Well above what the worker itself waits (`LIST_WAIT_MS`
 * 1.5 s) plus a cold start (`START_TIMEOUT_MS` 3 s + transpiling the graph); never below Orca's own
 * default of 30 s (the maximum Orca takes is 120 s).
 */
export const REQUEST_TIMEOUT_MS = 45_000;

/** First pause after a failed request; it doubles on each consecutive failure up to the maximum. */
export const COOLDOWN_BASE_MS = 1_000;
export const COOLDOWN_MAX_MS = 30_000;

/** Pause before asking again after `failures` consecutive failures (0 when the last request worked). */
export function cooldownMs(failures: number): number {
  if (!(failures > 0)) return 0;
  return Math.min(COOLDOWN_BASE_MS * 2 ** Math.min(failures - 1, 16), COOLDOWN_MAX_MS);
}

/** Which snapshot the panel shows: the worker run (`epoch`) and its revision counter. */
export interface Position {
  epoch: string;
  rev: number;
}

export function positionOf(response: SpecsListResponse): Position {
  return { epoch: response.epoch, rev: response.rev };
}

/** How many replaced runs the sync remembers (a run only ever gets replaced, so a few are plenty). */
export const RETIRED_LIMIT = 16;

/**
 * What an answer is, read ONCE (a getter or a Proxy can answer differently, or throw): a snapshot
 * with its position (`epoch` a string, `rev` a finite number), an object that is not one
 * (`malformed`: the view draws what it can, or the error), or something that cannot be read at all
 * (`unreadable`: not an object, or reading it throws; counted as a failed request).
 */
function read(response: unknown): Position | "malformed" | "unreadable" {
  try {
    if (typeof response !== "object" || response === null) return "unreadable";
    const { epoch, rev } = response as { epoch?: unknown; rev?: unknown };
    return typeof epoch === "string" && typeof rev === "number" && Number.isFinite(rev) ? { epoch, rev } : "malformed";
  } catch {
    return "unreadable";
  }
}

function isStalePosition(shown: Position | null, incoming: Position, retired: readonly string[]): boolean {
  if (shown === null) return false;
  if (retired.includes(incoming.epoch)) return true;
  return incoming.epoch === shown.epoch && incoming.rev < shown.rev;
}

/**
 * True when `incoming` is OLDER than what is shown and must be dropped:
 * - the run (`epoch`) it comes from was already replaced by a newer one (`retired`): a late answer of
 *   a worker that is gone. Epochs are random, so "newer" cannot be read off them; the sync remembers
 *   the ones it saw being replaced, and a run never comes back once replaced;
 * - or it is the same run and its `rev` is lower. `rev` only grows inside one run: a new run (the
 *   worker was reloaded, or killed idle and started by the next request) restarts at 0 under a new
 *   `epoch`, so an epoch the panel has not seen is never older, whatever its `rev`.
 * An answer that is not a valid snapshot (no string `epoch`, no finite `rev`, not even an object) is
 * never judged stale: the view decides what to draw for it.
 */
export function isStale(shown: Position | null, incoming: SpecsListResponse, retired: readonly string[] = []): boolean {
  const position = read(incoming);
  return typeof position === "string" ? false : isStalePosition(shown, position, retired);
}

/** Hands out tokens; only the newest one is `current` (two opens in flight: the older answer loses). */
export interface Latest {
  begin(): number;
  isCurrent(token: number): boolean;
}

export function latest(): Latest {
  let newest = 0;
  return {
    begin: () => ++newest,
    isCurrent: (token) => token === newest,
  };
}

/** Why a refresh is asked: `mount` and `retry` ignore the backoff; `heartbeat` never queues behind a request. */
export type RefreshReason = "mount" | "retry" | "changed" | "open-error" | "heartbeat";

export interface SyncDeps {
  fetch(): Promise<SpecsListResponse>;
  /** Called with a response that is not stale. */
  apply(response: SpecsListResponse): void;
  /** Called when a request failed (rejected, timed out). */
  fail(): void;
  now(): number;
  /** Runs `fn` once after `ms`; returns what cancels it. */
  after(ms: number, fn: () => void): () => void;
}

export interface Sync {
  /** Never rejects. Resolves when the request it started (or joined) and any queued one are done. */
  refresh(reason: RefreshReason): Promise<void>;
  /** After this, nothing is fetched and no late answer is applied. */
  dispose(): void;
}

/**
 * One request in flight at a time, and at most one waiting behind it: a burst of `specs.changed`
 * collapses into "ask once more when this one ends", which is enough because the answer is the
 * whole list. After a failure nothing retries by itself, and a trigger inside the backoff does not
 * start a request: so a dead worker costs one request per pause, never a loop. But a trigger means
 * the list on screen is out of date, so it is OWED: one timer re-reads when the pause ends (many
 * triggers, one timer), unless a refresh that passes first pays the debt. `mount` and `retry` are the
 * person's or the panel's own start and are never held back; a `retry` queued behind a failing
 * request is tried once more.
 */
export function createSync(deps: SyncDeps): Sync {
  let disposed = false;
  let inFlight: Promise<void> | null = null;
  let queued: "soft" | "forced" | null = null;
  let failures = 0;
  let blockedUntil = 0;
  let shown: Position | null = null;
  const retired: string[] = [];
  let cancelOwed: (() => void) | null = null;

  function settleDebt(): void {
    cancelOwed?.();
    cancelOwed = null;
  }

  /** A trigger arrived while a request may not start: re-read when the pause ends. */
  function owe(): void {
    if (disposed || cancelOwed !== null) return;
    cancelOwed = deps.after(Math.max(0, blockedUntil - deps.now()), () => {
      cancelOwed = null;
      void sync.refresh("changed");
    });
  }

  /** The request failed, or answered something that cannot be read: report it and back off. */
  function failed(): false {
    failures += 1;
    blockedUntil = deps.now() + cooldownMs(failures);
    deps.fail();
    return false;
  }

  function show(response: SpecsListResponse): void {
    try {
      deps.apply(response);
    } catch {
      // drawing is the panel's business; a failure there must not stop the sync
    }
  }

  async function once(): Promise<boolean> {
    let response: SpecsListResponse | undefined;
    let position: Position | "malformed" | "unreadable";
    try {
      response = await deps.fetch();
      position = read(response);
    } catch {
      position = "unreadable";
    }
    if (disposed) return false;
    if (position === "unreadable") return failed();
    failures = 0;
    blockedUntil = 0;
    // A malformed answer is only shown (the view reports it): it never becomes the baseline, and it
    // never retires the real epoch, so the good answers after it are not taken for old ones.
    if (position === "malformed") {
      show(response as SpecsListResponse);
      return true;
    }
    if (isStalePosition(shown, position, retired)) return true;
    if (shown !== null && shown.epoch !== position.epoch) {
      retired.push(shown.epoch);
      if (retired.length > RETIRED_LIMIT) retired.shift();
    }
    shown = position;
    show(response as SpecsListResponse);
    return true;
  }

  async function run(): Promise<void> {
    try {
      for (;;) {
        const ok = await once();
        const next = queued;
        queued = null;
        if (disposed || next === null) return;
        if (!ok && next !== "forced") {
          owe(); // the trigger queued behind this request is not lost
          return;
        }
      }
    } finally {
      inFlight = null;
    }
  }

  const sync: Sync = {
    refresh(reason) {
      if (disposed) return Promise.resolve();
      const forced = reason === "mount" || reason === "retry";
      if (inFlight !== null) {
        if (reason !== "heartbeat" && queued !== "forced") queued = forced ? "forced" : "soft";
        return inFlight;
      }
      if (!forced && deps.now() < blockedUntil) {
        owe();
        return Promise.resolve();
      }
      settleDebt(); // this request serves whoever asked before
      inFlight = run();
      return inFlight;
    },
    dispose() {
      disposed = true;
      queued = null;
      settleDebt();
    },
  };
  return sync;
}
