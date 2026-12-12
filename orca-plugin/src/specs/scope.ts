import type { HostPort } from "./ports";

/** One worktree of the focused project, as `workspace.list` reports it. */
export interface ScopeWorktree {
  /** The `workspace.list` id; equal to the `workspaceId` of `workspace.readContext`. */
  id: string;
  name: string;
  /** Path of the worktree itself (never derived from the project path). Empty only when `remote`. */
  path: string;
  branch?: string;
  /** Not read from this machine's disk (ssh, runtime, WSL or unknown host). */
  remote: boolean;
  /** The worktree that has focus. */
  current: boolean;
}

export interface Scope {
  /** Id of the focused workspace; absent when nothing resolvable is focused. */
  focusId?: string;
  /** Project the scope belongs to; set whenever a focus resolves. */
  projectId?: string;
  worktrees: ScopeWorktree[];
  /** The host cut the `workspace.list` answer short. */
  truncated: boolean;
}

const WSL_PATH = /^\/\/wsl(\.localhost|\$)(\/|$)/i;

function emptyScope(truncated = false): Scope {
  return { worktrees: [], truncated };
}

/** Slash-normalized UNC form, so every spelling of a WSL share compares alike. */
function isWslPath(path: string): boolean {
  const unified = path.trim().replace(/\\/g, "/").replace(/^\/\/\?\/UNC\//i, "//");
  return WSL_PATH.test(unified);
}

/** Property read that never throws and only trusts non-empty strings. */
function str(obj: unknown, key: string): string | undefined {
  try {
    if (typeof obj !== "object" || obj === null) return undefined;
    const value = (obj as Record<string, unknown>)[key];
    return typeof value === "string" && value !== "" ? value : undefined;
  } catch {
    return undefined;
  }
}

function prop(obj: unknown, key: string): unknown {
  try {
    return typeof obj === "object" && obj !== null ? (obj as Record<string, unknown>)[key] : undefined;
  } catch {
    return undefined;
  }
}

/** Only a null/absent host or `local` is read from disk; everything else is remote. */
function isRemote(hostId: unknown, path: string): boolean {
  if (isWslPath(path)) return true;
  if (hostId === null || hostId === undefined) return false;
  return !(typeof hostId === "string" && hostId.toLowerCase() === "local");
}

/**
 * Worktrees of the project that has focus in Orca. Never throws: a failing or
 * malformed host answer yields an empty scope. Read-only; no disk access.
 */
export async function resolveScope(host: HostPort): Promise<Scope> {
  try {
    const focusId = str(await host.call("workspace.readContext"), "workspaceId");
    if (!focusId) return emptyScope();

    const list = await host.call("workspace.list");
    const rows = prop(list, "workspaces");
    if (!Array.isArray(rows)) return emptyScope();
    const truncated = prop(list, "truncated") === true;

    const focusRow = rows.find((r) => str(r, "id") === focusId);
    const projectId = str(focusRow, "projectId");
    if (!projectId) return emptyScope(truncated);

    const worktrees: ScopeWorktree[] = [];
    for (const r of rows) {
      const id = str(r, "id");
      if (!id || str(r, "projectId") !== projectId) continue;
      const rawPath = str(r, "path") ?? "";
      const remote = isRemote(prop(r, "hostId"), rawPath);
      if (!remote && !rawPath) continue;
      const wt: ScopeWorktree = {
        id,
        name: str(r, "name") ?? "",
        path: rawPath,
        remote,
        current: id === focusId,
      };
      const branch = str(r, "branch");
      if (branch !== undefined) wt.branch = branch;
      worktrees.push(wt);
    }
    return { focusId, projectId, worktrees, truncated };
  } catch {
    return emptyScope();
  }
}
