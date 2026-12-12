import type { SpecRow, SpecsListResponse, WorktreeGroup } from "../protocol";
import type { Scope } from "./scope";
import type { FileSystem } from "../vendor/io/filesystem";
import { buildSpecModels } from "../vendor/model/aggregate";
import type { SpecModel } from "../vendor/parser/types";

/** Workspace-relative root of the specs (ADR-7: a constant, no setting). */
const SPECS_ROOT = "specs";

// `title`, `branch` and `parseError` come from one line of a user file and have no natural
// bound; Orca caps a `specs.list` response at 1 MiB, so each is cut to a short length.
export const MAX_TITLE_CHARS = 200;
export const MAX_BRANCH_CHARS = 200;
export const MAX_NAME_CHARS = 200;
export const MAX_PARSE_ERROR_CHARS = 300;
const ELLIPSIS = "…";

/** Cut `text` to at most `max` UTF-16 units, ending in an ellipsis, never inside a surrogate pair. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - ELLIPSIS.length;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // would keep a high surrogate without its pair
  return text.slice(0, end) + ELLIPSIS;
}

/** Project a parsed spec into the lightweight wire row (no tasks, no paths). */
export function toSpecRow(model: SpecModel): SpecRow {
  const row: SpecRow = {
    specDirName: model.specDirName,
    specId: model.specId,
    title: truncate(model.title, MAX_TITLE_CHARS),
    status: model.status,
    pipelineState: model.pipelineState,
    tasksDone: model.tasks.filter((t) => t.status === "done").length,
    tasksTotal: model.tasks.length,
    openClarifications: model.clarifications.length,
    hasPlan: model.hasPlan,
    hasTasks: model.hasTasks,
  };
  if (model.branch !== undefined) row.branch = truncate(model.branch, MAX_BRANCH_CHARS);
  if (model.parseError !== undefined) {
    row.parseError = truncate(model.parseError, MAX_PARSE_ERROR_CHARS);
  }
  return row;
}

/**
 * Path separators of this platform. A backslash is a separator only on Windows: on POSIX it is
 * an ordinary file-name character, so a directory named `x\..\y` must not read as `y`.
 */
const SEPARATORS = process.platform === "win32" ? ["/", "\\"] : ["/"];

/** Directory part of a path (platform separators). Also the key for per-spec failures. */
function dirKey(filePath: string): string {
  const idx = Math.max(...SEPARATORS.map((sep) => filePath.lastIndexOf(sep)));
  return idx === -1 ? "" : filePath.slice(0, idx);
}

function baseName(filePath: string): string {
  return filePath.slice(dirKey(filePath).length + 1);
}

/** The errno token (`EACCES`) of an error, or undefined. Never the message: it carries paths. */
function errorCode(err: unknown): string | undefined {
  try {
    const code = (err as { code?: unknown } | null | undefined)?.code;
    return typeof code === "string" && /^[A-Z][A-Z0-9_]{1,31}$/.test(code) ? code : undefined;
  } catch {
    return undefined; // a hostile `code` getter must not reject the snapshot
  }
}

/**
 * Wraps a FileSystem so one unreadable file cannot reject the whole listing: a failed read or
 * existence check returns a neutral value and is remembered, per spec directory, with a
 * sanitized reason (file name and errno code only, never a path or file content: Art. VI).
 */
class IsolatingFileSystem implements FileSystem {
  readonly failures = new Map<string, string>();

  constructor(
    private readonly inner: FileSystem,
    private readonly onFailure?: (code: string) => void,
  ) {}

  findFiles(folderFsPath: string, pattern: string): Promise<string[]> {
    return this.inner.findFiles(folderFsPath, pattern);
  }

  async readFileText(absoluteFsPath: string): Promise<string> {
    try {
      return await this.inner.readFileText(absoluteFsPath);
    } catch (err) {
      this.note("read", absoluteFsPath, err);
      return "";
    }
  }

  async exists(absoluteFsPath: string): Promise<boolean> {
    try {
      return await this.inner.exists(absoluteFsPath);
    } catch (err) {
      this.note("check", absoluteFsPath, err);
      return false;
    }
  }

  private note(verb: "read" | "check", filePath: string, err: unknown): void {
    const key = dirKey(filePath);
    if (this.failures.has(key)) return; // keep the first failure of the spec
    const code = errorCode(err);
    this.failures.set(key, `Could not ${verb} ${baseName(filePath)}${code ? ` (${code})` : ""}`);
    try {
      this.onFailure?.(code ?? `${verb}_failed`); // a code only: never the message or the path
    } catch {
      // contained: a failing observer must not reject the snapshot
    }
  }
}

/**
 * Locate every `specs/<dir>/spec.md`. If the glob itself fails (typically one directory the
 * process cannot enter), list the directories and probe them one by one so a single bad
 * directory costs one row, not the worktree. A directory that fails with an errno is kept as
 * a candidate so the read then fails and records the reason. If listing fails too: no specs.
 */
async function findSpecFiles(fs: FileSystem, worktreeFsPath: string): Promise<string[]> {
  try {
    return await fs.findFiles(worktreeFsPath, `${SPECS_ROOT}/*/spec.md`);
  } catch {
    /* fall through to the per-directory probe */
  }
  let entries: string[];
  try {
    entries = await fs.findFiles(worktreeFsPath, `${SPECS_ROOT}/*`);
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    const name = baseName(entry);
    if (name.startsWith("_")) continue; // `_product` and friends are not spec directories
    try {
      found.push(...(await fs.findFiles(worktreeFsPath, `${SPECS_ROOT}/${name}/spec.md`)));
    } catch (err) {
      if (errorCode(err) !== undefined) found.push(`${entry}/spec.md`);
    }
  }
  return found;
}

/**
 * Rows of one worktree, in the aggregator's order (spec id descending), already mapped by
 * `toSpecRow`. Never rejects on a filesystem error: a spec whose files cannot be read stays
 * listed with `status: 'unknown'` and a sanitized `parseError`; a worktree with no readable
 * `specs/` yields `[]`. `onFailure` hears the first failed read or check of each spec directory
 * as a code only (errno token, else `read_failed` / `check_failed`).
 */
export async function buildWorktreeSnapshot(
  fs: FileSystem,
  worktree: { name: string; fsPath: string },
  onFailure?: (code: string) => void,
): Promise<SpecRow[]> {
  const isolating = new IsolatingFileSystem(fs, onFailure);
  const paths = await findSpecFiles(isolating, worktree.fsPath);
  // buildSpecModels runs the glob itself; hand it the located paths instead so the probe's
  // result is the one used (and the vendored aggregator stays untouched).
  const located: FileSystem = {
    findFiles: async () => paths,
    readFileText: (p) => isolating.readFileText(p),
    exists: (p) => isolating.exists(p),
  };
  const models = await buildSpecModels(located, [worktree], SPECS_ROOT);
  return models.map((model) => {
    const reason = isolating.failures.get(dirKey(model.specPath));
    if (reason === undefined) return toSpecRow(model);
    return toSpecRow({ ...model, status: "unknown", parseError: reason });
  });
}

const HEADS_PREFIX = "refs/heads/";

/** Branch name without a leading `refs/heads/` (once); everything else is compared verbatim. */
export function shortBranch(branch: string | undefined): string {
  if (branch === undefined) return "";
  return branch.startsWith(HEADS_PREFIX) ? branch.slice(HEADS_PREFIX.length) : branch;
}

/**
 * Highlight the current feature. Pure: returns new groups and rows, inputs are never mutated.
 *
 * - The group whose `workspaceId` is `scope.focusId` gets `current: true`; every other group
 *   gets `current: false` (any stale mark in the input is overwritten).
 * - In that group only, the spec whose `branch` equals the branch of the focused worktree in
 *   `scope` gets `current: true`. Rows of other groups never do, even on the same branch.
 * - Branches compare exactly (case-sensitive, no trimming) after dropping one leading
 *   `refs/heads/` from each side. An empty or absent branch, on either side, never matches.
 * - Rows that are not current carry no `current` key (the DTO stays small).
 */
export function markCurrent(groups: WorktreeGroup[], scope: Scope): WorktreeGroup[] {
  const focusId = scope.focusId;
  const focusBranch = shortBranch(scope.worktrees.find((w) => w.id === focusId)?.branch);
  return groups.map((group) => {
    const focused = focusId !== undefined && group.workspaceId === focusId;
    const specs = group.specs.map((spec) => {
      const { current: _stale, ...rest } = spec;
      const match = focused && focusBranch !== "" && shortBranch(spec.branch) === focusBranch;
      return match ? { ...rest, current: true } : rest;
    });
    return { ...group, current: focused, specs };
  });
}

function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

/** First `count` rows across the groups, in order; groups are kept (possibly with no rows). */
function takeRows(groups: WorktreeGroup[], count: number): WorktreeGroup[] {
  let left = count;
  return groups.map((group) => {
    const specs = group.specs.slice(0, left);
    left -= specs.length;
    return { ...group, specs };
  });
}

/**
 * Keep a `specs.list` response under `maxBytes` of serialized JSON (UTF-8 bytes, not
 * characters: control characters cost 6 bytes each). Pure; returns `response` itself when it
 * already fits. Otherwise drops rows from the end (last group first) down to the largest
 * prefix that fits and sets `truncated: true`. Groups are always kept; if even the empty
 * groups exceed `maxBytes`, the result has no rows and is still `truncated`. Callers should
 * leave margin below Orca's 1 MiB limit.
 */
export function capResponse(response: SpecsListResponse, maxBytes: number): SpecsListResponse {
  if (jsonBytes(response) <= maxBytes) return response;
  const total = response.groups.reduce((n, g) => n + g.specs.length, 0);
  const build = (count: number): SpecsListResponse => ({
    ...response,
    groups: takeRows(response.groups, count),
    truncated: true,
  });
  // Size grows with the row count, so binary-search the largest prefix that fits.
  let lo = 0;
  // `hi` is `total - 1`: the full set did not fit, so at least one row goes and `truncated: true`
  // never claims a cut that did not happen (even when the flag's 1-byte saving would fit all rows).
  let hi = total - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (jsonBytes(build(mid)) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return build(lo);
}
