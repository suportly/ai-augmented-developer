import type { SpecRow, SpecsListResponse, TaskRow, WorktreeGroup } from "../protocol";
import type { Scope } from "./scope";
import type { FileSystem } from "../vendor/io/filesystem";
import { buildSpecModels } from "../vendor/model/aggregate";
import type { SpecModel, Task } from "../vendor/parser/types";

/** Workspace-relative root of the specs (ADR-7: a constant, no setting). */
const SPECS_ROOT = "specs";

// `title`, `branch` and `parseError` come from one line of a user file and have no natural
// bound; Orca caps a `specs.list` response at 1 MiB, so each is cut to a short length.
export const MAX_TITLE_CHARS = 200;
export const MAX_BRANCH_CHARS = 200;
export const MAX_NAME_CHARS = 200;
export const MAX_PARSE_ERROR_CHARS = 300;
export const MAX_TASK_ID_CHARS = 32;
const ELLIPSIS = "…";

/** Cut `text` to at most `max` UTF-16 units, ending in an ellipsis, never inside a surrogate pair. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - ELLIPSIS.length;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // would keep a high surrogate without its pair
  return text.slice(0, end) + ELLIPSIS;
}

/** Cut `text` to at most `max` UTF-16 units with no ellipsis, never inside a surrogate pair. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // would keep a high surrogate without its pair
  return text.slice(0, end);
}

/**
 * Project a parsed task into the wire row: id, cut title and status only. No line number and
 * no path (Art. VI). The id is cut to 32 UTF-16 units, the title like a spec title.
 */
export function toTaskRow(task: Task): TaskRow {
  return {
    id: cut(task.id, MAX_TASK_ID_CHARS),
    title: truncate(task.title, MAX_TITLE_CHARS),
    status: task.status,
  };
}

/**
 * Signature of a task list: FNV-1a (32 bits) over `id|status|title` of each task, tasks joined
 * by a newline, plus the total count; lowercase hex. It changes when only a status changes
 * (the `done/total` counter would not) and is equal when nothing changed. Not a secret: it only
 * lets the service tell whether a re-read changed anything the panel could show.
 */
export function tasksSig(tasks: readonly TaskRow[]): string {
  let hash = 0x811c9dc5;
  const feed = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  };
  for (const t of tasks) {
    feed(`${t.id}|${t.status}|${t.title}\n`);
  }
  feed(`#${tasks.length}`);
  return hash.toString(16).padStart(8, "0");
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

/** What one read of a worktree yields: the rows and the cut tasks of each spec that has some. */
export interface WorktreeSnapshot {
  rows: SpecRow[];
  tasks: Map<string, TaskRow[]>;
}

/**
 * Rows of one worktree, in the aggregator's order (spec id descending), already mapped by
 * `toSpecRow`, and the cut tasks of each spec (`tasks`, keyed by `specDirName`, in file order;
 * a spec with no `tasks.md` or no task has no entry). The rows never carry `tasks`: the
 * service attaches them on request. Never rejects on a filesystem error: a spec whose files
 * cannot be read stays listed with `status: 'unknown'` and a sanitized `parseError`; a worktree
 * with no readable `specs/` yields no rows. `onFailure` hears the first failed read or check of each spec directory
 * as a code only (errno token, else `read_failed` / `check_failed`).
 */
export async function buildWorktreeSnapshot(
  fs: FileSystem,
  worktree: { name: string; fsPath: string },
  onFailure?: (code: string) => void,
): Promise<WorktreeSnapshot> {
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
  const tasks = new Map<string, TaskRow[]>();
  const rows = models.map((model) => {
    if (model.tasks.length > 0) tasks.set(model.specDirName, model.tasks.map(toTaskRow));
    const reason = isolating.failures.get(dirKey(model.specPath));
    if (reason === undefined) return toSpecRow(model);
    return toSpecRow({ ...model, status: "unknown", parseError: reason });
  });
  return { rows, tasks };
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

/** Entries of `open` that are looked at; the rest of a longer array is never touched. */
export const MAX_OPEN_SPECS = 100;
/** Longest `workspaceId` / `specDirName` (UTF-16 units) an `open` entry may carry. */
export const MAX_OPEN_FIELD_CHARS = 1024;
/** Tasks returned for one spec; `tasksTotal` keeps the real count. */
export const MAX_TASKS_PER_SPEC = 200;

/** One own-or-inherited read that can never throw: a hostile getter or Proxy yields undefined. */
function safeGet(target: unknown, key: string | number): unknown {
  try {
    return (target as Record<string | number, unknown>)[key];
  } catch {
    return undefined;
  }
}

/**
 * The (workspaceId -> specDirNames) pairs a `specs.list` request asks tasks for. Total: any
 * input yields a (possibly empty) map and nothing throws. Only the first `MAX_OPEN_SPECS`
 * entries are looked at (by index; the rest of a long array is not iterated); an entry counts
 * when it is an object whose `workspaceId` and `specDirName` are strings of at most
 * `MAX_OPEN_FIELD_CHARS` units. Each field is read once. Duplicates collapse. Whether a pair
 * names a real row is decided by `attachTasks`.
 */
export function parseOpenSpecs(open: unknown): Map<string, Set<string>> {
  const wanted = new Map<string, Set<string>>();
  let count = 0;
  try {
    if (!Array.isArray(open)) return wanted;
    count = Math.min(MAX_OPEN_SPECS, Number(open.length) || 0);
  } catch {
    return wanted;
  }
  for (let i = 0; i < count; i++) {
    const entry = safeGet(open, i);
    if (typeof entry !== "object" || entry === null) continue;
    const workspaceId = safeGet(entry, "workspaceId");
    const specDirName = safeGet(entry, "specDirName");
    if (typeof workspaceId !== "string" || typeof specDirName !== "string") continue;
    if (workspaceId.length > MAX_OPEN_FIELD_CHARS || specDirName.length > MAX_OPEN_FIELD_CHARS) continue;
    const dirs = wanted.get(workspaceId) ?? new Set<string>();
    dirs.add(specDirName);
    wanted.set(workspaceId, dirs);
  }
  return wanted;
}

/**
 * Attach `tasks` to the requested rows. Pure: returns new groups and rows, inputs are never
 * mutated. Only rows of a local group that match a wanted pair get `tasks` (the first
 * `MAX_TASKS_PER_SPEC` stored tasks of the spec, in order; `[]` when it has none); every other
 * row, and every row of a remote group, is returned as it was, with no `tasks` key.
 */
export function attachTasks(
  groups: WorktreeGroup[],
  wanted: ReadonlyMap<string, ReadonlySet<string>>,
  tasksOf: (workspaceId: string, specDirName: string) => readonly TaskRow[] | undefined,
): WorktreeGroup[] {
  if (wanted.size === 0) return groups;
  return groups.map((group) => {
    const dirs = wanted.get(group.workspaceId);
    if (!dirs || group.remote) return group;
    const specs = group.specs.map((spec) => {
      if (!dirs.has(spec.specDirName)) return spec;
      const { tasks: _stale, ...rest } = spec;
      return { ...rest, tasks: (tasksOf(group.workspaceId, spec.specDirName) ?? []).slice(0, MAX_TASKS_PER_SPEC) };
    });
    return { ...group, specs };
  });
}

function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

/** The response with every row's tasks cut to the first `k` (rows without `tasks` are as they were). */
function withTaskCap(response: SpecsListResponse, k: number): SpecsListResponse {
  return {
    ...response,
    groups: response.groups.map((group) => ({
      ...group,
      specs: group.specs.map((spec) => (spec.tasks === undefined ? spec : { ...spec, tasks: spec.tasks.slice(0, k) })),
    })),
  };
}

/** The response with no row carrying `tasks` at all. */
function withoutTasks(response: SpecsListResponse): SpecsListResponse {
  return {
    ...response,
    groups: response.groups.map((group) => ({
      ...group,
      specs: group.specs.map((spec) => {
        if (spec.tasks === undefined) return spec;
        const { tasks: _t, ...rest } = spec;
        return rest;
      }),
    })),
  };
}

function rowCount(response: SpecsListResponse): number {
  return response.groups.reduce((n, g) => n + g.specs.length, 0);
}

/**
 * Fit the tasks of a `specs.list` response into a byte budget so they never make `capResponse`
 * cut a spec. `response` carries `tasks` on the requested rows (already at most
 * `MAX_TASKS_PER_SPEC` each); the base is the same response with no `tasks` key. The tasks part
 * is what the whole serialized response grows over the base (the `"tasks":[...]` wrapper and
 * the commas of each requested row included) and it may not pass
 * `min(maxTasksBytes, maxResponseBytes - base)`. When it does, every requested row is cut to the
 * same count `k` (its head; a row with fewer keeps all), the largest `k` that fits, down to
 * `tasks: []`. The check is always on the whole serialized response, so the size cannot be off
 * by the wrapper. Pure.
 *
 * One rule for the edge where not even `k = 0` fits the budget: `capResponse(base)` is the
 * reference (its row count and `truncated`, i.e. what 0037 answers). The requested rows get
 * `tasks: []` only when `capResponse` over those rows keeps exactly the same rows and the same
 * `truncated`; otherwise the base itself is returned (no `tasks` key = "not loaded"), byte for
 * byte the 0037 answer. So the tasks never cost a spec, whether the rows fit the cap or already
 * overflow it.
 *
 * The 256 KiB ceiling is soft at `k = 0`: the empty `,"tasks":[]` wrappers add about 11 bytes per
 * requested row (at most about 1.1 KB for 100 rows) even when the budget is spent.
 */
export function fitTasks(
  response: SpecsListResponse,
  maxResponseBytes: number,
  maxTasksBytes: number,
): SpecsListResponse {
  const hasTasks = response.groups.some((g) => g.specs.some((s) => s.tasks !== undefined));
  if (!hasTasks) return response;
  const base = withoutTasks(response);
  const baseBytes = jsonBytes(base);
  const budget = Math.min(maxTasksBytes, maxResponseBytes - baseBytes);
  const fits = (k: number): boolean => jsonBytes(withTaskCap(response, k)) - baseBytes <= budget;
  if (fits(MAX_TASKS_PER_SPEC)) return response;
  if (fits(0)) {
    // Size grows with k, so binary-search the largest k that fits.
    let lo = 0;
    let hi = MAX_TASKS_PER_SPEC - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(mid)) lo = mid;
      else hi = mid - 1;
    }
    return withTaskCap(response, lo);
  }
  const empty = withTaskCap(response, 0);
  const reference = capResponse(base, maxResponseBytes);
  const capped = capResponse(empty, maxResponseBytes);
  const same = rowCount(capped) === rowCount(reference) && capped.truncated === reference.truncated;
  return same ? empty : base;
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
