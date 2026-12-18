// Orca worker entry point (ADR-1): wires the tested pieces together and nothing else.
// Read-only: the worker reads spec files and asks the host to show them; it writes nothing.
//
// It does not import the generated `orca` typings (they are not in the repository); `OrcaLike`
// is the structural slice of `OrcaWorkerApi` that this file uses, which the real object satisfies.
import { join } from "node:path";
import { logSafe } from "./log";
import { ARTIFACT_OPEN, SPECS_CHANGED, SPECS_LIST } from "./protocol";
import type { ArtifactOpenRequest, SpecsListResponse } from "./protocol";
import { NodeFileSystem } from "./specs/nodeFileSystem";
import { NodeWatcher } from "./specs/nodeWatcher";
import { openArtifact } from "./specs/openArtifact";
import type { DirExists, HostPort, Watcher } from "./specs/ports";
import { SpecsService, withTimeout } from "./specs/service";
import type { Clock } from "./specs/watch";
import type { FileSystem } from "./vendor/io/filesystem";

/** `specs.list` waits at most this long for the reads in flight (the first listing). */
export const LIST_WAIT_MS = 1500;

/** `fs.exists` of `artifact.open` slower than this counts as a host failure (a hung mount). */
export const EXISTS_TIMEOUT_MS = 2000;

/** Activation waits at most this long for the initial scope; the plugin starts either way. */
export const START_TIMEOUT_MS = 3000;

interface Disposable {
  dispose(): void;
}

/** The part of Orca's `OrcaWorkerApi` the worker uses (`orca/worker` typings are not vendored). */
export interface OrcaLike {
  host: { call(method: string, params?: unknown): Promise<unknown> };
  events: { on(event: string, handler: (payload: unknown) => void | Promise<void>): Disposable };
  panels: {
    handle(name: string, handler: (input: unknown) => unknown): Disposable;
    post(event: string, payload?: unknown): void;
  };
  log(message: string): void;
}

/** Test seams; `activate(orca)` uses the real Node adapters. */
export interface WorkerDeps {
  fs?: FileSystem;
  watcher?: Watcher;
  clock?: Clock;
  dirExists?: DirExists;
}

export interface Worker {
  /** Idempotent: closes watchers and timers and releases the handlers and subscriptions. */
  deactivate(): Promise<void>;
}

const WORKSPACE_EVENTS = ["workspace.created", "workspace.removed", "workspace.changed"] as const;

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function release(handle: Disposable | undefined): void {
  try {
    handle?.dispose();
  } catch {
    // contained: a failing release must not stop the others
  }
}

/** Logs a refused `artifact.open`: the reason, and the request's names only if they are well-formed. */
function logOpenFailure(
  log: (event: string, fields?: Record<string, unknown>) => void,
  input: unknown,
  reason: string,
  known: SpecsListResponse,
): void {
  let specDirName: unknown;
  let artifact: unknown;
  try {
    if (typeof input === "object" && input !== null) {
      specDirName = (input as Record<string, unknown>).specDirName;
      artifact = (input as Record<string, unknown>).artifact;
    }
  } catch {
    // a hostile request is logged without its fields
  }
  // The panel is not trusted: a name is logged only when it is a row we know (it is then a real
  // directory name); `logSafe` also drops one that is not `NNNN-slug` and an `artifact` outside the enum.
  const isKnown = known.groups.some((g) => g.specs.some((s) => s.specDirName === specDirName));
  log("open", { reason, specDirName: isKnown ? specDirName : undefined, artifact });
}

/** The `open` of a `specs.list` request. Total: a hostile input (getter, Proxy, non-object) yields `undefined`. */
function readOpen(input: unknown): unknown {
  try {
    return typeof input === "object" && input !== null ? (input as { open?: unknown }).open : undefined;
  } catch {
    return undefined;
  }
}

export async function createWorker(orca: OrcaLike, deps: WorkerDeps = {}): Promise<Worker> {
  const fs = deps.fs ?? new NodeFileSystem();
  const clock = deps.clock ?? realClock;
  const log = (event: string, fields?: Record<string, unknown>): void => logSafe((message) => orca.log(message), event, fields);
  const host: HostPort = { call: (method, params) => orca.host.call(method, params ?? {}) };

  let lastScan: string | undefined;
  const service = new SpecsService({
    host,
    fs,
    watcher: deps.watcher ?? new NodeWatcher(),
    clock,
    ...(deps.dirExists ? { dirExists: deps.dirExists } : {}),
    // A hint only (ADR-4): the panel fetches the data with `specs.list`.
    onChanged: ({ rev }) => orca.panels.post(SPECS_CHANGED, { rev }),
    // Logs: codes and counts only, through `logSafe` (the service never sees a message or a path).
    onError: ({ code }) => log("error", { code }),
    // Only when the counts changed since the last line (a scan fallback rereads every 2 s).
    onScan: (counts) => {
      const key = `${counts.worktrees}/${counts.specs}/${counts.failed}`;
      if (key === lastScan) return;
      lastScan = key;
      log("scan", { ...counts });
    },
  });

  const handles: Disposable[] = [];

  // Decision: no panel exists yet in this task, so the first `specs.list` is taken as "a panel
  // is open" and turns on the watchers' scan fallback (it only runs while subscribed).
  let subscribed = false;
  handles.push(
    orca.panels.handle(SPECS_LIST, async (input) => {
      if (!subscribed) {
        subscribed = true;
        service.setSubscribed(true);
      }
      // Every call waits briefly for the reads in flight (`start()` resolves before the first
      // ones): only latency, it always answers, with what it has when the limit is reached.
      await service.whenReady(LIST_WAIT_MS);
      // `open` comes from the panel (not trusted): read once, never throws; the service validates it.
      return service.list(readOpen(input));
    }),
  );

  handles.push(
    orca.panels.handle(ARTIFACT_OPEN, async (input) => {
      const response = await openArtifact(host, service.list(), input as ArtifactOpenRequest, {
        // The absolute path exists only here: never in a DTO, a host call or a log.
        exists: async (workspaceId, relPath) => {
          const base = service.pathOf(workspaceId);
          if (base === undefined) return false;
          return withTimeout(fs.exists(join(base, ...relPath.split("/"))), EXISTS_TIMEOUT_MS, clock);
        },
        onStale: (workspaceId) => void service.refreshWorktree(workspaceId),
      });
      if (!response.opened) logOpenFailure(log, input, response.reason, service.list());
      return response;
    }),
  );

  for (const name of WORKSPACE_EVENTS) {
    handles.push(orca.events.on(name, (payload) => service.handleHostEvent(name, payload)));
  }

  // Handlers and subscriptions are in place first, so no event is lost while the scope loads.
  try {
    await withTimeout(service.start(), START_TIMEOUT_MS, clock);
  } catch {
    log("start", { code: "start_timeout" });
  }

  let done = false;
  return {
    async deactivate() {
      if (done) return;
      done = true;
      service.dispose();
      for (const handle of handles) release(handle);
    },
  };
}

let running: Worker | undefined;

/** Orca calls the default export once, with `orca` only. */
export default async function activate(orca: OrcaLike): Promise<void> {
  await running?.deactivate();
  running = await createWorker(orca);
}

/** Optional hook: Orca awaits it (up to 2 s) before stopping the worker. */
export async function deactivate(): Promise<void> {
  const current = running;
  running = undefined;
  await current?.deactivate();
}
