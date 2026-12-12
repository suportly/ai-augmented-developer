// Opens a spec artifact in Orca's editor (ADR-5). Read-only: no disk writes, no logs.
//
// The panel never sends a path. The path is built here from the snapshot and a
// fixed artifact list, relative to the worktree with `/` separators (the host
// refuses absolute paths and `..`).
import type { ArtifactOpenRequest, ArtifactOpenResponse, SpecsListResponse } from "../protocol";
import type { HostPort } from "./ports";

/** What the worker keeps: only the groups are needed to resolve a request. */
export type OpenArtifactSnapshot = Pick<SpecsListResponse, "groups">;

/** Injected collaborators; without `exists` the worker trusts the snapshot only. */
export interface OpenArtifactDeps {
  /** Whether `relPath` (worktree-relative, `/` separators) still exists in that worktree. */
  exists?: (worktreeId: string, relPath: string) => boolean | Promise<boolean>;
  /** Called when the snapshot is out of date (file listed but gone): the caller re-reads that worktree. */
  onStale?: (worktreeId: string) => void;
}

const ARTIFACTS = ["spec", "plan", "tasks"] as const;

// Fresh objects per call: a caller mutating one response must not affect the next.
const invalid = (): ArtifactOpenResponse => ({ opened: false, reason: "invalid" });
const missing = (): ArtifactOpenResponse => ({ opened: false, reason: "missing" });
const hostError = (): ArtifactOpenResponse => ({ opened: false, reason: "host" });

function isSafeDirName(name: string): boolean {
  return (
    name !== "" &&
    name !== "." &&
    !name.includes("..") &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("\0")
  );
}

/**
 * True only when the host says the worktree in focus is `workspaceId`.
 * Decision (ADR-5): a failing or empty `readContext` means the focus is
 * unknown, so it counts as "not in focus" and `workspace.open` runs (it only
 * shows the worktree, so a redundant call is harmless).
 */
async function isFocused(host: HostPort, workspaceId: string): Promise<boolean> {
  try {
    const ctx = await host.call("workspace.readContext");
    if (typeof ctx !== "object" || ctx === null) return false;
    const id = (ctx as { workspaceId?: unknown }).workspaceId;
    return typeof id === "string" && id === workspaceId;
  } catch {
    return false;
  }
}

function confirmed(result: unknown): boolean {
  return typeof result === "object" && result !== null && (result as { opened?: unknown }).opened === true;
}

/** Fire-and-forget: a failing (or rejecting) `onStale` must never affect the answer. */
function notifyStale(deps: OpenArtifactDeps | undefined, workspaceId: string): void {
  try {
    const out: unknown = deps?.onStale?.(workspaceId);
    // `Promise.resolve` also adopts thenables that are not real Promises.
    Promise.resolve(out).catch(() => undefined);
  } catch {
    // ignored on purpose
  }
}

export async function openArtifact(
  host: HostPort,
  snapshot: OpenArtifactSnapshot,
  req: ArtifactOpenRequest,
  deps?: OpenArtifactDeps,
): Promise<ArtifactOpenResponse> {
  // `req` crosses IPC: validate shape and types at runtime. Lookups go through
  // array `find` with strict equality, never through property access on
  // request-controlled keys (so `__proto__` and friends are just unknown names).
  // Reading `req` can itself throw (getters, Proxy): that is also `invalid`.
  let workspaceId: string;
  let path: string;
  let listed: boolean;
  try {
    if (typeof req !== "object" || req === null || Array.isArray(req)) return invalid();
    const fields = req as unknown as Record<string, unknown>;
    const wid = fields.workspaceId;
    const dir = fields.specDirName;
    const artifact = fields.artifact;
    if (typeof wid !== "string" || typeof dir !== "string" || typeof artifact !== "string") return invalid();
    if (!ARTIFACTS.some((a) => a === artifact)) return invalid();
    if (!isSafeDirName(dir)) return invalid();

    const group = snapshot.groups.find((g) => g.workspaceId === wid);
    if (!group || group.remote) return invalid();
    const row = group.specs.find((s) => s.specDirName === dir);
    if (!row) return invalid();

    workspaceId = wid;
    path = `specs/${dir}/${artifact}.md`;
    // `spec.md` has no flag: only `deps.exists` can tell it is gone.
    listed = artifact === "plan" ? row.hasPlan === true : artifact === "tasks" ? row.hasTasks === true : true;
  } catch {
    return invalid();
  }

  // The host does not report a missing file (`editor.open` answers `opened: true`),
  // so existence is decided here, before any host call: a missing artifact must
  // not move the focus (no `workspace.open`).
  if (!listed) return missing();
  // `deps` is read inside the try: a hostile getter must end as `host`, never as a rejection.
  let present = true;
  try {
    const exists = deps?.exists;
    if (exists) present = (await exists(workspaceId, path)) === true;
  } catch {
    return hostError();
  }
  if (!present) {
    notifyStale(deps, workspaceId);
    return missing();
  }

  try {
    if (!(await isFocused(host, workspaceId))) {
      // Only a rejection counts as failure here: the real answer of
      // `workspace.open` was never observed in the field (only the .d.ts says
      // `{ opened: true }`), so the response is ignored.
      await host.call("workspace.open", { workspaceId });
    }
    // `editor.open` answering `{ opened: true }` was observed (research.md T001b).
    if (!confirmed(await host.call("editor.open", { workspaceId, path }))) return hostError();
  } catch {
    // Host errors can carry paths; never forward the message (Art. VI).
    return hostError();
  }
  return { opened: true };
}
