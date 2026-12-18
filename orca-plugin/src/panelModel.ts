// View model of the panel tree (T025). Pure: no `orca` import, no I/O, never mutates its input.
// The panel (T027) feeds `buildTree` into the Orca `Tree` and resolves presses with `buildActions`.
import type {
  ArtifactKind,
  ArtifactOpenRequest,
  ArtifactOpenResponse,
  OpenSpec,
  SpecRow,
  SpecsListResponse,
  TaskRow,
  WorktreeGroup,
} from "./protocol";
import type { TaskStatus } from "./vendor/parser/types";

/**
 * Tree node, structurally the same as Orca's `TreeItem` (`key`, `label`, `description?`, `icon?`,
 * `disabled?`, `hasChildren?`, `children?`). It carries no extra fields: Orca's Tree takes plain
 * items, so what a press means lives in `buildActions`, keyed by `key`. `icon` is only set on a task
 * leaf, and only to a `TaskIcon`: a subset of Orca's `IconName` literal union.
 * `scripts/orca-types.check.ts` assigns `buildTree(...).items` to `readonly TreeItem[]`.
 */
export interface TreeNode {
  key: string;
  label: string;
  description?: string;
  icon?: TaskIcon;
  disabled?: boolean;
  hasChildren?: boolean;
  children?: readonly TreeNode[];
}

/** The Orca icons a task leaf can wear (each one is a member of Orca's `IconName`). */
export type TaskIcon = "more" | "play" | "error" | "check" | "info";

/** One icon per task status, five distinct ones: the icon is the main signal in a 258 px panel. */
export const TASK_ICONS: Record<TaskStatus, TaskIcon> = {
  pending: "more",
  in_progress: "play",
  blocked: "error",
  done: "check",
  unknown: "info",
};

/** What a node stands for, with the raw (unescaped) ids the worker expects. */
export type NodeTarget =
  | { kind: "group"; workspaceId: string }
  | { kind: "spec"; workspaceId: string; specDirName: string }
  | { kind: "artifact"; workspaceId: string; specDirName: string; artifact: ArtifactKind };

export interface TreeResult {
  items: TreeNode[];
  /** True when specs were cut to stay under `MAX_TREE_ITEMS`. */
  clipped: boolean;
  /** How many specs the cut left out, across all groups. */
  hiddenSpecs: number;
  /**
   * The specs actually drawn open (with their artifacts): the keys that were asked for AND fit. An
   * open spec that did not fit comes back collapsed and lazy, so it must not be handed to the Orca
   * Tree as `expanded` (Orca would show a loading row forever). `shownExpanded` builds that set.
   */
  open: ReadonlySet<string>;
  /**
   * Tasks that exist but are not drawn, summed over the specs drawn open whose row carried `tasks`:
   * `tasksTotal` minus the leaves drawn (all of `tasksTotal` when tasks are off). A row without the
   * `tasks` field ("not loaded") counts 0. Specs cut by `clipped` are a different count (`hiddenSpecs`).
   */
  hiddenTasks: number;
}

/**
 * Orca refuses a Tree beyond 2000 items (every level counts). Staying under it keeps a margin.
 * Groups, specs, expanded artifacts and the "more" notes all count.
 */
export const MAX_TREE_ITEMS = 1900;

/**
 * Orca also refuses a whole render beyond ~512 KiB of data (`maxTreeBytes`: per node, 32 + the
 * `JSON.stringify` length of its props, in UTF-16 units; the host's render lane meters the same data in
 * UTF-8 bytes against 640 KiB). A long title is cheap in items and dear in bytes: 1900 rows with 200
 * character titles are ~740 KiB. The budget is the UTF-8 length of the JSON of the items plus the
 * `expanded` keys: never smaller than the UTF-16 measure, so it covers both meters. 400 KiB leaves the
 * rest of the panel (banners, the Tree's own props) well inside the 512 KiB.
 */
export const MAX_TREE_BYTES = 400 * 1024;

const CURRENT_MARK = "●";
const PARSE_ERROR_LIMIT = 120;
/**
 * Orca: `label` and `key` are 1..1024 UTF-16 code units (`string.length`, as zod and the tree parser
 * count them, not UTF-8 bytes). 256 units leave a wide margin for a row that is read in a 258 px panel.
 */
const LABEL_LIMIT = 256;
/** Each key segment is capped (in code units), so a three-segment key stays well under 1024. */
const KEY_PART_LIMIT = 300;
/** Description of a remote worktree that is not in focus: its specs were not read. */
export const REMOTE_GROUP_NOTE = "remote workspace, not read";
const UNNAMED_WORKTREE = "(unnamed worktree)";
const UNNAMED_SPEC = "(unnamed spec)";
const ARTIFACTS: readonly { artifact: ArtifactKind; file: string; present: (r: SpecRow) => boolean }[] = [
  { artifact: "spec", file: "spec.md", present: () => true },
  { artifact: "plan", file: "plan.md", present: (r) => r.hasPlan },
  { artifact: "tasks", file: "tasks.md", present: (r) => r.hasTasks },
];

/**
 * `value` cut to at most `limit` UTF-16 units, never between the two halves of a surrogate pair: a lone
 * surrogate is drawn as U+FFFD and does not survive UTF-8, so a cut key would not match the key Orca
 * hands back in `onToggle` / `onAction`.
 */
function cut(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const high = value.charCodeAt(limit - 1);
  return value.slice(0, high >= 0xd800 && high <= 0xdbff ? limit - 1 : limit);
}

/** UTF-8 length of `text` without `TextEncoder` or `Buffer` (the panel runs in a sandbox): a lone surrogate counts as U+FFFD. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** FNV-1a, 32 bits: a short stable fingerprint to keep a shortened key unique. */
function fingerprint(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * One key segment. `%` and `/` are escaped, so the only raw `/` in a key are the separators. An empty
 * id becomes `%00` (raw `%00` is escaped to `%2500`, so it cannot clash; Orca refuses an empty key).
 * A segment over the cap is cut and ends in `~<fingerprint of the whole value>`.
 */
function part(value: string): string {
  if (value === "") return "%00";
  const escaped = value.replace(/%/g, "%25").replace(/\//g, "%2F");
  if (escaped.length <= KEY_PART_LIMIT) return escaped;
  return `${cut(escaped, KEY_PART_LIMIT - 9)}~${fingerprint(value)}`;
}

/**
 * Makes the keys of one sibling set distinct. A key repeats when two ids differ only past the
 * shortening cut and share its 32-bit fingerprint, or when the worker repeats an id; Orca refuses
 * the whole render for a repeated key. A repeat gets `%dup<n>` (`part` never emits `%d`, so no
 * natural key matches). Order is the input's, never what is on screen, so the suffixes do not move
 * when the tree is cut: `buildTree` and `buildActions` agree on every key.
 */
function distinct(keys: readonly string[]): string[] {
  const seen = new Set<string>();
  return keys.map((key) => {
    let unique = key;
    for (let n = 2; seen.has(unique); n++) unique = `${key}%dup${n}`;
    seen.add(unique);
    return unique;
  });
}

function clampLabel(label: string): string {
  return label.length > LABEL_LIMIT ? `${cut(label, LABEL_LIMIT - 1)}…` : label;
}

function mark(label: string, current: boolean | undefined): string {
  return clampLabel(current ? `${CURRENT_MARK} ${label}` : label);
}

function groupLabel(group: WorktreeGroup): string {
  const name = group.name.trim();
  const branch = group.branch.trim();
  const base = name && branch ? `${name} · ${branch}` : name || branch || UNNAMED_WORKTREE;
  return mark(base, group.current);
}

function specLabel(row: SpecRow): string {
  const title = row.title.trim();
  const base = title ? `${row.specId} — ${title}` : row.specDirName.trim() || row.specId.trim() || UNNAMED_SPEC;
  return mark(base, row.current);
}

function shortError(message: string): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > PARSE_ERROR_LIMIT ? `${flat.slice(0, PARSE_ERROR_LIMIT - 1)}…` : flat;
}

/**
 * `implementing · 3/5 tasks · 2 open · approved`: counter only with tasks, `open` only when > 0, and
 * the status always last. The panel is about 258 px wide and Orca cuts the description at its tail, so
 * the pipeline state, the progress and the open count (what the person acts on) come first and the
 * status, the least volatile part, takes the cut. A spec whose header could not be read keeps its
 * pipeline state and progress and ends in `unknown status (<short reason>)`.
 */
function specDescription(row: SpecRow): string {
  const parts: string[] = [row.pipelineState];
  if (row.tasksTotal > 0) parts.push(`${row.tasksDone}/${row.tasksTotal} tasks`);
  if (row.openClarifications > 0) parts.push(`${row.openClarifications} open`);
  if (row.status === "unknown") {
    const reason = row.parseError ? shortError(row.parseError) : "";
    parts.push(reason ? `unknown status (${reason})` : "unknown status");
  } else {
    parts.push(row.status);
  }
  return parts.join(" · ");
}

function moreNote(groupKey: string, hidden: number): TreeNode {
  return {
    key: `${groupKey}/%more`, // raw `%m` never comes out of `part`, so no spec or artifact key matches
    label: `… ${hidden} more spec${hidden === 1 ? "" : "s"} not shown`,
    disabled: true,
  };
}

interface Built {
  items: TreeNode[];
  hiddenSpecs: number;
  open: Set<string>;
  hiddenTasks: number;
  /** Specs drawn open whose row carried the `tasks` field: with none, the task stage has nothing to do. */
  loaded: number;
}

/** The most task leaves one spec ever gets (the worker's own cut, `MAX_TASKS_PER_SPEC`); the model must not import worker code. */
const MAX_TASK_CAP = 200;

function noteOf(specKey: string, hidden: number): TreeNode {
  return {
    key: `${specKey}/%tasksmore`, // `t:` task keys, `spec`/`plan`/`tasks` artifact keys and `part` (escapes `%`) never start with `%t`
    label: `… ${hidden} more task${hidden === 1 ? "" : "s"} not shown`,
    disabled: true,
  };
}

/** What the Tree is given and Orca measures: the items and the `expanded` keys (every group, plus the open specs), in UTF-8 bytes of JSON. */
function treeBytes(built: Built): number {
  const expanded = [...built.items.map((group) => group.key), ...built.open];
  return utf8Length(JSON.stringify(built.items)) + utf8Length(JSON.stringify(expanded));
}

/** A task as the worker sent it, once known to be drawable (non-empty string id, string title); anything else is skipped. */
function drawableTasks(row: SpecRow): TaskRow[] {
  const { tasks } = row;
  if (!Array.isArray(tasks)) return [];
  return tasks.filter(
    (t): t is TaskRow => typeof t === "object" && t !== null && typeof t.id === "string" && t.id !== "" && typeof t.title === "string",
  );
}

/** A status the worker sent, or `unknown` for anything that is not one of ours (never throws). */
function statusOf(task: TaskRow): TaskStatus {
  const raw: unknown = task.status;
  return typeof raw === "string" && Object.prototype.hasOwnProperty.call(TASK_ICONS, raw) ? (raw as TaskStatus) : "unknown";
}

function taskLabel(task: TaskRow): string {
  const title = task.title.trim();
  return clampLabel(title ? `${task.id} — ${title}` : task.id);
}

/**
 * What a spec draws of its tasks under `taskCap` (`null`: tasks off, nothing drawn and no note).
 * `undefined` when the row has no `tasks` field ("not loaded": only artifacts, no note, not counted).
 * `total` is `tasksTotal` when it is a safe non-negative integer, else the tasks at hand, and never
 * less than them; `drawn` is the head of the list, at most `taskCap`; `hidden` is what the note says.
 */
function taskPlan(row: SpecRow, taskCap: number | null): { all: TaskRow[]; drawn: number; total: number } | undefined {
  if (!Array.isArray(row.tasks)) return undefined;
  const all = drawableTasks(row);
  const raw: unknown = row.tasksTotal;
  const total = typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? Math.max(raw, all.length) : all.length;
  return { all, drawn: taskCap === null ? 0 : Math.min(taskCap, all.length), total };
}

/** Items a spec costs against the budget: itself, plus its artifacts, task leaves and the cut note when expanded. */
function specCost(row: SpecRow, expanded: boolean, taskCap: number | null): number {
  if (!expanded) return 1;
  const plan = taskCap === null ? undefined : taskPlan(row, taskCap);
  const tasks = plan ? plan.drawn + (plan.total > plan.drawn ? 1 : 0) : 0;
  return 1 + ARTIFACTS.filter((a) => a.present(row)).length + tasks;
}

/**
 * Fair split of `budget` between groups (smallest demand first, each gets at most its demand and an
 * equal share of what is left), so no group is starved while another one is full.
 */
function allotments(demands: number[], budget: number): number[] {
  const out = new Array<number>(demands.length).fill(0);
  const order = demands.map((d, i) => i).sort((a, b) => demands[a] - demands[b]);
  let left = Math.max(0, budget);
  order.forEach((i, rank) => {
    const share = Math.floor(left / (order.length - rank));
    out[i] = Math.min(demands[i], share);
    left -= out[i];
  });
  return out;
}

function build(
  snapshot: SpecsListResponse,
  isExpanded: (specKey: string) => boolean,
  limit: number,
  onNode: (node: TreeNode, target: NodeTarget) => void,
  taskCap: number | null,
): Built {
  const groupKeys = distinct(snapshot.groups.map((g) => part(g.workspaceId)));
  // Spec keys of EVERY row, cut or not, so a cut never changes the key of one that stays.
  const specKeys = snapshot.groups.map((g, gi) =>
    distinct(g.specs.map((row) => part(row.specDirName))).map((p) => `${groupKeys[gi]}/${p}`),
  );
  const costOf = (gi: number, si: number, row: SpecRow) => specCost(row, isExpanded(specKeys[gi][si]), taskCap);
  const demands = snapshot.groups.map((g, gi) => g.specs.reduce((sum, row, si) => sum + costOf(gi, si, row), 0));
  const total = snapshot.groups.length + demands.reduce((a, b) => a + b, 0);
  // Under the cap nothing is cut. Over it, each group keeps a slot for its group row and its note.
  const allot =
    total <= limit ? demands : allotments(demands, limit - 2 * snapshot.groups.length);

  let hiddenSpecs = 0;
  let hiddenTasks = 0;
  let loaded = 0;
  const open = new Set<string>();
  const items = snapshot.groups.map((group, gi) => {
    const groupKey = groupKeys[gi];
    let used = 0;
    const specs: TreeNode[] = [];
    for (const [si, row] of group.specs.entries()) {
      const specKey = specKeys[gi][si];
      const expanded = isExpanded(specKey);
      const full = specCost(row, expanded, taskCap);
      // A spec that no longer fits with its artifacts is still shown, collapsed, if one slot is left.
      const showOpen = expanded && used + full <= allot[gi];
      if (!showOpen && used + 1 > allot[gi]) break;
      used += showOpen ? full : 1;
      const spec: TreeNode = { key: specKey, label: specLabel(row), description: specDescription(row) };
      if (showOpen) {
        open.add(specKey);
        const leaves: TreeNode[] = ARTIFACTS.filter((a) => a.present(row)).map((a) => {
          const node: TreeNode = { key: `${specKey}/${a.artifact}`, label: a.file };
          onNode(node, {
            kind: "artifact",
            workspaceId: group.workspaceId,
            specDirName: row.specDirName,
            artifact: a.artifact,
          });
          return node;
        });
        const plan = taskPlan(row, taskCap);
        if (plan) {
          loaded++;
          hiddenTasks += plan.total - plan.drawn;
          // `distinct` gives a prefix the keys it has in the whole list, so a cut never renames a leaf that stays.
          const head = plan.all.slice(0, plan.drawn);
          const taskKeys = distinct(head.map((t) => `t:${part(t.id)}`));
          head.forEach((t, ti) => {
            const status = statusOf(t);
            const node: TreeNode = {
              key: `${specKey}/${taskKeys[ti]}`,
              label: taskLabel(t),
              description: status.replace(/_/g, " "),
              icon: TASK_ICONS[status],
            };
            // A task opens the `tasks.md` of its own spec (and worktree): no line, no new target kind.
            onNode(node, { kind: "artifact", workspaceId: group.workspaceId, specDirName: row.specDirName, artifact: "tasks" });
            leaves.push(node);
          });
          if (taskCap !== null && plan.total > plan.drawn) leaves.push(noteOf(specKey, plan.total - plan.drawn));
        }
        spec.children = leaves;
      } else {
        spec.hasChildren = true; // lazy: Orca asks for the children when the row opens
      }
      onNode(spec, { kind: "spec", workspaceId: group.workspaceId, specDirName: row.specDirName });
      specs.push(spec);
    }
    const hidden = group.specs.length - specs.length;
    hiddenSpecs += hidden;
    if (hidden > 0) specs.push(moreNote(groupKey, hidden));
    const node: TreeNode = { key: groupKey, label: groupLabel(group) };
    if (group.remote === true) node.description = REMOTE_GROUP_NOTE;
    if (specs.length > 0) node.children = specs;
    onNode(node, { kind: "group", workspaceId: group.workspaceId });
    return node;
  });
  return { items, hiddenSpecs, open, hiddenTasks, loaded };
}

/**
 * One group per worktree (always carrying its specs), one parent per spec, one leaf per existing
 * artifact. Order is the worker's. Specs are lazy: a spec whose key is not in `expanded` has
 * `hasChildren: true` and no `children`; the panel keeps the open keys (from `onToggle`) and passes
 * them back. `open` is what was really drawn open (see `TreeResult.open`). A remote group out of
 * focus carries `REMOTE_GROUP_NOTE` as its description. Keys are unique (`distinct`). Over `MAX_TREE_ITEMS` the tail of each group is cut (fair share per group) and the
 * group ends in a disabled `… N more specs not shown` note; `clipped` and `hiddenSpecs` say so.
 *
 * Task leaves (rows that carry `tasks`) are cut before specs: the base is drawn without them, and only
 * when it cuts no spec is the largest `taskCap` (0..200, the same for every open spec, each keeping
 * the head of its list) searched whose tree still cuts no spec and fits the budgets. A spec with
 * `tasksTotal` above what it draws ends in a disabled `… N more tasks not shown`; `hiddenTasks` sums N.
 * When even `taskCap` 0 does not fit, or the base is cut, tasks stay off (no leaves, no notes).
 */
export function buildTree(snapshot: SpecsListResponse, expanded: ReadonlySet<string> = new Set()): TreeResult {
  const isOpen = (key: string) => expanded.has(key);
  const draw = (limit: number, taskCap: number | null) => build(snapshot, isOpen, limit, () => undefined, taskCap);
  const result = (built: Built): TreeResult => ({
    items: built.items,
    clipped: built.hiddenSpecs > 0,
    hiddenSpecs: built.hiddenSpecs,
    open: built.open,
    hiddenTasks: built.hiddenTasks,
  });
  // Stage 1, the base: the 0037 tree, tasks off (no leaves, no notes).
  let built = draw(MAX_TREE_ITEMS, null);
  if (treeBytes(built) > MAX_TREE_BYTES) {
    // Too many bytes for the item count: look for the largest item limit whose tree fits. A bigger
    // limit never draws less, so the size only grows with it; the cut is still the fair, tail-first
    // one (each group keeps the head of its list; an open spec that no longer fits closes first).
    let fits: Built | undefined;
    let lo = 0;
    let hi = MAX_TREE_ITEMS - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const attempt = draw(mid, null);
      if (treeBytes(attempt) <= MAX_TREE_BYTES) {
        lo = mid;
        fits = attempt;
      } else hi = mid - 1;
    }
    // `lo` is 0 when nothing but the group rows fits: that is as small as the tree gets.
    built = lo === 0 ? draw(0, null) : fits!;
    return result(built); // a base that is cut by bytes keeps tasks off
  }
  const base = built;
  // Stage 2, tasks: they are cut before specs, so only a base that cuts no spec may carry them (and
  // a base with no loaded task list has nothing to draw: the 0037 tree, untouched). The largest cap,
  // the same for every open spec, whose tree still cuts no spec, closes no open one and fits the
  // byte budget; a bigger cap never draws less, so the predicate is monotone up to one note leaf (the note disappears when a spec shows all its tasks, so the size may dip by a few bytes there); the result always fits, and may miss the exact maximum by a task or two in that narrow window.
  if (base.hiddenSpecs === 0 && base.loaded > 0) {
    const fits = (taskCap: number): Built | undefined => {
      const attempt = draw(MAX_TREE_ITEMS, taskCap);
      return attempt.hiddenSpecs === 0 && attempt.open.size === base.open.size && treeBytes(attempt) <= MAX_TREE_BYTES
        ? attempt
        : undefined;
    };
    let best = fits(0); // even one note per open spec may not fit: then tasks stay off
    if (best) {
      let lo = 0;
      let hi = MAX_TASK_CAP;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const attempt = fits(mid);
        if (attempt) {
          lo = mid;
          best = attempt;
        } else hi = mid - 1;
      }
      built = best;
    }
  }
  return result(built);
}

/**
 * Node key -> what it stands for, for the press handler (T027). The map covers EVERY possible key
 * (every group, spec and artifact, nothing clipped, nothing lazy): a press only arrives from a
 * visible key, and the "more" notes are disabled so they have no entry.
 */
export function buildActions(snapshot: SpecsListResponse): ReadonlyMap<string, NodeTarget> {
  const targets = new Map<string, NodeTarget>();
  build(snapshot, () => true, Infinity, (node, target) => targets.set(node.key, target), Infinity);
  return targets;
}

// ---------------------------------------------------------------------------------------------
// Panel state (T026). Which of the screens the panel draws, as a discriminated union. Every text a
// state carries is fixed in this file: never a path, spec content or exception message (Art. VI).
// ---------------------------------------------------------------------------------------------

export const EMPTY_MESSAGE = "No specs found under `specs/`";
export const REMOTE_MESSAGE = "Only local workspaces are read";
export const TRUNCATED_NOTICE = "The list was cut to fit the response limit; some specs are not shown";
export const CLIPPED_NOTICE = "The list is too long for the panel; some specs are not shown";
/** Fixed, like the others: no id, title, path or count of the specs whose tasks were cut (Art. VI). */
export const TASKS_CLIPPED_NOTICE = "Some tasks are not shown";
export const UNAVAILABLE_MESSAGE = "The spec list could not be displayed";
export const REMOTE_OTHERS_NOTICE = "Remote workspaces are not read";

/** Why the last `artifact.open` failed: the `reason` of `ArtifactOpenResponse`, or one the model does not know. */
export type OpenFailureReason = Extract<ArtifactOpenResponse, { opened: false }>["reason"] | "unknown";
export type ErrorReason = OpenFailureReason | "unavailable";

/** The states that are not an error: what the panel shows when nothing failed to open. */
export type BaseViewState =
  | { kind: "tree"; tree: TreeResult; notices: readonly string[] }
  | { kind: "truncated"; tree: TreeResult; notices: readonly string[] }
  // `notices` only when something else needs saying: a remote worktree out of focus was not read.
  | { kind: "empty"; message: string; notices?: readonly string[] }
  | { kind: "remote"; message: string };

export type ViewState =
  | BaseViewState
  // `base` is the view underneath (absent when the snapshot is unusable), so the list stays visible.
  | { kind: "error"; reason: ErrorReason; message: string; base?: BaseViewState };

/** Compile-time exhaustiveness: it stops compiling when the protocol gains a reason the switch below lacks. */
function unknownReason(_unhandled: never): "unknown" {
  return "unknown";
}

/**
 * One fixed message per reason; a `switch` (not a lookup table) so `constructor` and `__proto__` are
 * plain strings. `raw` is untrusted: the cast lets the compiler check every protocol reason is
 * handled, while at run time the `default` still catches whatever else arrives.
 */
function openFailure(raw: string): { reason: OpenFailureReason; message: string } {
  const reason = raw as Extract<ArtifactOpenResponse, { opened: false }>["reason"];
  switch (reason) {
    case "missing":
      // The panel asks for the list again after `missing` and `invalid` (T028), but the message does
      // not promise it: the refresh can fail, and the row is only gone once the new list says so.
      return { reason, message: "That file no longer exists" };
    case "host":
      return { reason, message: "Orca could not open the file" };
    case "invalid":
      return { reason, message: "That spec is no longer in the list" };
    default:
      return { reason: unknownReason(reason), message: "The file could not be opened" };
  }
}

/** `null`, `undefined`, `""` and `false` mean "nothing failed"; anything else is a failure. */
function parseOpenError(value: unknown): { reason: OpenFailureReason; message: string } | undefined {
  if (value === undefined || value === null || value === "" || value === false) return undefined;
  return openFailure(typeof value === "string" ? value : "");
}

/**
 * `undefined` when the snapshot cannot be drawn (malformed: anything the builder trips over, even
 * `null`); never throws and never keeps the cause.
 */
function baseState(snapshot: SpecsListResponse, expanded: ReadonlySet<string> | undefined): BaseViewState | undefined {
  try {
    const { groups } = snapshot;
    // Decision: a remote worktree in focus hides the other groups' tree too. The panel says what it
    // cannot do (read remote workspaces) rather than mix a partial list into that message; a project
    // does not mix local and remote worktrees in practice.
    if (groups.some((g) => g.current === true && g.remote === true)) {
      return { kind: "remote", message: REMOTE_MESSAGE };
    }
    const tree = buildTree(snapshot, expanded);
    // Order is part of the contract: the host cut, the panel cut specs, the panel cut tasks.
    const notices = [
      ...(snapshot.truncated === true ? [TRUNCATED_NOTICE] : []),
      ...(tree.clipped ? [CLIPPED_NOTICE] : []),
      ...(tree.hiddenTasks > 0 ? [TASKS_CLIPPED_NOTICE] : []),
    ];
    if (snapshot.truncated === true) return { kind: "truncated", tree, notices };
    if (groups.every((g) => g.specs.length === 0)) {
      return groups.some((g) => g.remote === true)
        ? { kind: "empty", message: EMPTY_MESSAGE, notices: [REMOTE_OTHERS_NOTICE] }
        : { kind: "empty", message: EMPTY_MESSAGE };
    }
    return { kind: "tree", tree, notices };
  } catch {
    return undefined; // a row the builder cannot read: the exception message is not shown
  }
}

/**
 * Pick the screen. Pure: never throws, never mutates, never echoes its inputs. Precedence:
 *
 * 1. `error`: the last open failed (`missing`, `host`, `invalid`, anything else is `unknown`); it
 *    carries the view underneath as `base`.
 * 2. `remote`: the worktree in focus is remote (shown instead of an empty list).
 * 3. `truncated`: the host cut the list (carries the tree that fits; also holds the `clipped` note and, last, `TASKS_CLIPPED_NOTICE`).
 * 4. `empty`: no group has a spec.
 * 5. `tree`, with the `clipped` note when `buildTree` cut specs and, last, `TASKS_CLIPPED_NOTICE` when `hiddenTasks > 0`.
 *
 * A snapshot that cannot be drawn is `error` / `unavailable` (or, when an open error is also
 * present, that open error without a `base`). `expanded` goes to `buildTree`.
 */
export function viewState(
  snapshot: SpecsListResponse,
  openError: unknown,
  expanded?: ReadonlySet<string>,
): ViewState {
  const base = baseState(snapshot, expanded);
  const failure = parseOpenError(openError);
  if (failure) return base ? { kind: "error", ...failure, base } : { kind: "error", ...failure };
  if (base) return base;
  return { kind: "error", reason: "unavailable", message: UNAVAILABLE_MESSAGE };
}

// ---------------------------------------------------------------------------------------------
// Panel interaction (T027). What the person has opened or folded, how a toggle or a press changes
// it, and what the panel draws for a `ViewState`. Pure, like everything above: the panel only
// stores the state in atoms, calls these and asks the worker to open what `pressNode` returns.
// ---------------------------------------------------------------------------------------------

/**
 * Plain JSON (it lives in a panel atom). `specs` are the spec keys the person opened; `collapsed`
 * the group keys they folded: groups start open, so a worktree that appears later is open too.
 */
export interface PanelUi {
  readonly specs: readonly string[];
  readonly collapsed: readonly string[];
  /** How many times `settle` dropped an open spec that did not fit (see `shownExpanded`). */
  readonly resets?: number;
}

export const INITIAL_UI: PanelUi = { specs: [], collapsed: [] };

function without(list: readonly string[], key: string): string[] {
  return list.filter((k) => k !== key);
}

function withKey(list: readonly string[], key: string): string[] {
  return list.includes(key) ? [...list] : [...list, key];
}

/** Opens or closes `key` as asked; the same object when `key` cannot be opened or nothing changes. */
function setOpen(ui: PanelUi, target: NodeTarget | undefined, key: string, open: boolean): PanelUi {
  if (target?.kind === "spec") {
    const specs = open ? withKey(ui.specs, key) : without(ui.specs, key);
    return specs.length === ui.specs.length && specs.every((k, i) => k === ui.specs[i]) ? ui : { ...ui, specs };
  }
  if (target?.kind === "group") {
    const collapsed = open ? without(ui.collapsed, key) : withKey(ui.collapsed, key);
    return collapsed.length === ui.collapsed.length && collapsed.every((k, i) => k === ui.collapsed[i])
      ? ui
      : { ...ui, collapsed };
  }
  return ui; // an artifact leaf, a "more" note or a key that is gone has nothing to open
}

function lookup(targets: ReadonlyMap<string, NodeTarget>, key: unknown): NodeTarget | undefined {
  return typeof key === "string" ? targets.get(key) : undefined;
}

/**
 * Orca's `onToggle({ key, expanded })`. Returns the SAME object when nothing changes (a leaf, an
 * unknown key, a malformed payload), so the panel can skip the write. `targets` is `buildActions`.
 */
export function toggleNode(ui: PanelUi, targets: ReadonlyMap<string, NodeTarget>, change: unknown): PanelUi {
  if (typeof change !== "object" || change === null) return ui;
  const { key, expanded } = change as { key?: unknown; expanded?: unknown };
  if (typeof key !== "string" || typeof expanded !== "boolean") return ui;
  return setOpen(ui, lookup(targets, key), key, expanded);
}

/**
 * Orca's `onAction({ key })` (Enter or double click): a spec opens (it never closes: that is what
 * the arrow is for), a leaf asks the worker to open that artifact with the raw ids, a group folds
 * or unfolds. Anything else does nothing.
 */
export function pressNode(
  ui: PanelUi,
  targets: ReadonlyMap<string, NodeTarget>,
  key: unknown,
): { ui: PanelUi; open?: ArtifactOpenRequest } {
  const target = lookup(targets, key);
  if (typeof key !== "string" || !target) return { ui };
  switch (target.kind) {
    case "spec":
      return { ui: setOpen(ui, target, key, true) };
    case "group":
      return { ui: setOpen(ui, target, key, ui.collapsed.includes(key)) };
    case "artifact":
      return { ui, open: { workspaceId: target.workspaceId, specDirName: target.specDirName, artifact: target.artifact } };
  }
}

/**
 * Keeps in `ui.specs` only the specs that really fit open (a key for a spec that is gone, or that
 * the cap left collapsed, is dropped). Call it after every change to `specs`, with the snapshot on
 * screen. Why it also counts a reset: Orca's Tree keeps its OWN record of open rows (an arrow press
 * adds a row to it before the panel answers) and only replaces it with `expanded` when `expanded`
 * CHANGES. A refused open leaves `expanded` as it was, so the row would stay open, with nothing to
 * show but a permanent "Loading…". `resets` makes `shownExpanded` change in that case.
 * Returns the same object when nothing was dropped; never throws.
 */
export function settle(snapshot: SpecsListResponse, ui: PanelUi): PanelUi {
  let open: ReadonlySet<string>;
  try {
    open = buildTree(snapshot, new Set(ui.specs)).open;
  } catch {
    return ui; // an unusable snapshot draws no tree, so there is nothing to keep in step with
  }
  const specs = ui.specs.filter((key) => open.has(key));
  return specs.length === ui.specs.length ? ui : { ...ui, specs, resets: (ui.resets ?? 0) + 1 };
}

/**
 * The `expanded` to give the Orca Tree: every group the person did not fold, plus the specs that
 * were really drawn open. Never a key whose node has no children (Orca would show "loading" for
 * it). After a reset it ends in a marker key (`%reset<n>`, which no node can have) so that the list
 * differs from the previous one and Orca replaces its own record with it (see `settle`).
 */
export function shownExpanded(ui: PanelUi, tree: TreeResult): string[] {
  const groups = tree.items.map((g) => g.key).filter((key) => !ui.collapsed.includes(key));
  const marker = ui.resets ? [`%reset${ui.resets}`] : [];
  return [...groups, ...tree.open, ...marker];
}

/**
 * True when `before` and `after` have the same open specs (by content, not by count: one key out and
 * another in, in one tick, is a change). The panel asks the worker again only when this is false.
 */
export function sameSpecKeys(before: PanelUi, after: PanelUi): boolean {
  if (before.specs === after.specs) return true;
  const kept = new Set(before.specs);
  return before.specs.length === after.specs.length && after.specs.every((key) => kept.has(key));
}

/** Most specs the panel names in one `specs.list` (the worker reads only this many, ADR-6; not imported from worker code). */
const MAX_OPEN_SPECS = 100;

/**
 * The `open` of `specs.list`: the specs the person has open, as raw ids (never a path), in the order they
 * opened them, at most `MAX_OPEN_SPECS`. `targets` is `buildActions` of the CURRENT snapshot, so a key
 * whose spec vanished is skipped (and does not use up the cap), and group, artifact or task keys are
 * not specs. Pure; a fresh array every time.
 */
export function openSpecsOf(ui: PanelUi, targets: ReadonlyMap<string, NodeTarget>): OpenSpec[] {
  const open: OpenSpec[] = [];
  for (const key of ui.specs) {
    if (open.length >= MAX_OPEN_SPECS) break;
    const target = targets.get(key);
    if (target?.kind === "spec") open.push({ workspaceId: target.workspaceId, specDirName: target.specDirName });
  }
  return open;
}

/** A fixed-text banner above the content. */
export interface Alert {
  tone: "danger" | "warning";
  text: string;
}

/** What to draw for a `ViewState`: banners first, then a message OR the tree (or only banners). */
export interface Screen {
  alerts: Alert[];
  message?: string;
  tree?: TreeResult;
}

export function screenOf(state: ViewState): Screen {
  switch (state.kind) {
    case "tree":
    case "truncated":
      return { alerts: state.notices.map((text) => ({ tone: "warning", text })), tree: state.tree };
    case "empty":
      return { alerts: (state.notices ?? []).map((text) => ({ tone: "warning", text })), message: state.message };
    case "remote":
      return { alerts: [], message: state.message };
    case "error": {
      const base = state.base ? screenOf(state.base) : { alerts: [] };
      return { ...base, alerts: [{ tone: "danger", text: state.message }, ...base.alerts] };
    }
  }
}
