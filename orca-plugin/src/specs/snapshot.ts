import type { SpecRow } from "../protocol";
import type { FileSystem } from "../vendor/io/filesystem";
import { buildSpecModels } from "../vendor/model/aggregate";
import type { SpecModel } from "../vendor/parser/types";

/** Workspace-relative root of the specs (ADR-7: a constant, no setting). */
const SPECS_ROOT = "specs";

// `title`, `branch` and `parseError` come from one line of a user file and have no natural
// bound; Orca caps a `specs.list` response at 1 MiB, so each is cut to a short length.
export const MAX_TITLE_CHARS = 200;
export const MAX_BRANCH_CHARS = 200;
export const MAX_PARSE_ERROR_CHARS = 300;
const ELLIPSIS = "…";

/** Cut `text` to at most `max` UTF-16 units, ending in an ellipsis, never inside a surrogate pair. */
function truncate(text: string, max: number): string {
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

/** Directory part of a path, accepting either separator. Also the key for per-spec failures. */
function dirKey(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  return idx === -1 ? "" : filePath.slice(0, idx);
}

function baseName(filePath: string): string {
  return filePath.slice(dirKey(filePath).length + 1);
}

/** The errno token (`EACCES`) of an error, or undefined. Never the message: it carries paths. */
function errorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{1,31}$/.test(code) ? code : undefined;
}

/**
 * Wraps a FileSystem so one unreadable file cannot reject the whole listing: a failed read or
 * existence check returns a neutral value and is remembered, per spec directory, with a
 * sanitized reason (file name and errno code only, never a path or file content: Art. VI).
 */
class IsolatingFileSystem implements FileSystem {
  readonly failures = new Map<string, string>();

  constructor(private readonly inner: FileSystem) {}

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
    try {
      found.push(...(await fs.findFiles(worktreeFsPath, `${SPECS_ROOT}/${baseName(entry)}/spec.md`)));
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
 * `specs/` yields `[]`.
 */
export async function buildWorktreeSnapshot(
  fs: FileSystem,
  worktree: { name: string; fsPath: string },
): Promise<SpecRow[]> {
  const isolating = new IsolatingFileSystem(fs);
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
