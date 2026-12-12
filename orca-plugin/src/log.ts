// The only way the worker writes to `orca.log` (Art. VI): a log line carries counts, the name of
// a spec directory and codes, never content. The whitelist below is the whole policy: a field
// that is not listed, or whose value is not of the listed shape, is dropped, not "cleaned".
// Callers never pass an `Error` message, a path, a title or file text, and this function would
// drop them anyway: those shapes cannot pass any of the patterns.

/** Where lines go: `orca.log`. */
export type LogSink = (message: string) => void;

const PREFIX = "spec-explorer:";

/** Counts: non-negative integers (bounded so a bogus value cannot become a long line). */
const COUNT_KEYS = ["worktrees", "specs", "failed"] as const;
const MAX_COUNT = 1_000_000_000;

/** `0037-orca-spec-explorer`: four digits, then a lowercase slug. Anything else is not a spec dir. */
const SPEC_DIR = /^[0-9]{4}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SPEC_DIR_CHARS = 80;

/**
 * `code` is validated by shape, and callers only ever pass two kinds of value: an errno token
 * taken from `error.code` (`EACCES`, `EMFILE`: an `E` plus up to 11 capitals or digits, the
 * longest real one is `ENAMETOOLONG`) or one of the fixed codes of this implementation, a closed
 * list. A message, a path or a free string is never a `code`; whatever does not fit is dropped.
 */
const ERRNO = /^E[A-Z0-9]{1,11}$/;
const FIXED_CODES: ReadonlySet<string> = new Set([
  "read_failed",
  "check_failed",
  "read_timeout",
  "sync_timeout",
  "watch_failed",
  "start_timeout",
]);

/** The `reason` of `ArtifactOpenResponse` and the artifact kinds: closed enums. */
const REASONS: ReadonlySet<string> = new Set(["missing", "host", "invalid"]);
const ARTIFACTS: ReadonlySet<string> = new Set(["spec", "plan", "tasks"]);

const EVENT = /^[a-z][a-z0-9_]{0,31}$/;

function count(value: unknown): string | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT
    ? String(value)
    : undefined;
}

function matching(value: unknown, pattern: RegExp, max: number): string | undefined {
  return typeof value === "string" && value.length <= max && pattern.test(value) ? value : undefined;
}

function code(value: unknown): string | undefined {
  return matching(value, ERRNO, 12) ?? member(value, FIXED_CODES);
}

function member(value: unknown, set: ReadonlySet<string>): string | undefined {
  return typeof value === "string" && set.has(value) ? value : undefined;
}

/** Reads one field without ever throwing (a hostile getter or Proxy just drops the field). */
function read(fields: unknown, key: string): unknown {
  try {
    return typeof fields === "object" && fields !== null ? (fields as Record<string, unknown>)[key] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Writes one line `spec-explorer: <event> key=value ...` to `log`. Never throws. Allowed fields,
 * in this order: the counts `worktrees`, `specs`, `failed`; `specDirName` (`NNNN-slug`); `code`
 * (errno token or one of the fixed codes); `reason` (`missing | host | invalid`); `artifact`
 * (`spec | plan | tasks`). Everything else is dropped. `event` is a short lowercase token;
 * anything else is written as `unknown`.
 */
export function logSafe(log: LogSink, event: string, fields?: Record<string, unknown>): void {
  try {
    const parts = [PREFIX, matching(event, EVENT, 32) ?? "unknown"];
    const add = (key: string, value: string | undefined): void => {
      if (value !== undefined) parts.push(`${key}=${value}`);
    };
    for (const key of COUNT_KEYS) add(key, count(read(fields, key)));
    add("specDirName", matching(read(fields, "specDirName"), SPEC_DIR, MAX_SPEC_DIR_CHARS));
    add("code", code(read(fields, "code")));
    add("reason", member(read(fields, "reason"), REASONS));
    add("artifact", member(read(fields, "artifact"), ARTIFACTS));
    log(parts.join(" "));
  } catch {
    // contained: logging must never break the worker
  }
}
