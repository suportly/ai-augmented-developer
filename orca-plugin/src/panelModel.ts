// View model of the panel tree (T025). Pure: no `orca` import, no I/O, never mutates its input.
// The panel (T027) feeds `buildTree` into the Orca `Tree` and resolves presses with `buildActions`.
import type { ArtifactKind, SpecRow, SpecsListResponse, WorktreeGroup } from "./protocol";

/**
 * Tree node, structurally the same as Orca's `TreeItem` (`key`, `label`, `description?`, `icon?`,
 * `disabled?`, `hasChildren?`, `children?`). It carries no extra fields: Orca's Tree takes plain
 * items, so what a press means lives in `buildActions`, keyed by `key`. `icon` is left out on
 * purpose (Orca types it as the `IconName` literal union; nothing here uses it).
 * `scripts/orca-types.check.ts` assigns `buildTree(...).items` to `readonly TreeItem[]`.
 */
export interface TreeNode {
  key: string;
  label: string;
  description?: string;
  disabled?: boolean;
  hasChildren?: boolean;
  children?: readonly TreeNode[];
}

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
}

/**
 * Orca refuses a Tree beyond 2000 items (every level counts). Staying under it keeps a margin.
 * Groups, specs, expanded artifacts and the "more" notes all count.
 */
export const MAX_TREE_ITEMS = 1900;

const CURRENT_MARK = "●";
const PARSE_ERROR_LIMIT = 120;
/** Orca: `label` and `key` are 1..1024 and a label prop is 1 KiB; 256 chars stay under 1 KiB in bytes. */
const LABEL_LIMIT = 256;
/** Each key segment is capped, so a three-segment key stays well under 1024. */
const KEY_PART_LIMIT = 300;
const UNNAMED_WORKTREE = "(unnamed worktree)";
const UNNAMED_SPEC = "(unnamed spec)";
const ARTIFACTS: readonly { artifact: ArtifactKind; file: string; present: (r: SpecRow) => boolean }[] = [
  { artifact: "spec", file: "spec.md", present: () => true },
  { artifact: "plan", file: "plan.md", present: (r) => r.hasPlan },
  { artifact: "tasks", file: "tasks.md", present: (r) => r.hasTasks },
];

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
  return `${escaped.slice(0, KEY_PART_LIMIT - 9)}~${fingerprint(value)}`;
}

function clampLabel(label: string): string {
  return label.length > LABEL_LIMIT ? `${label.slice(0, LABEL_LIMIT - 1)}…` : label;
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
 * `implementing · 3/5 tasks · 2 open`: counter only with tasks, `open` only when > 0. A spec whose
 * header could not be read keeps its pipeline state and progress and ends in
 * `unknown status (<short reason>)`.
 */
function specDescription(row: SpecRow): string {
  const parts: string[] = [row.pipelineState];
  if (row.tasksTotal > 0) parts.push(`${row.tasksDone}/${row.tasksTotal} tasks`);
  if (row.openClarifications > 0) parts.push(`${row.openClarifications} open`);
  if (row.status === "unknown") {
    const reason = row.parseError ? shortError(row.parseError) : "";
    parts.push(reason ? `unknown status (${reason})` : "unknown status");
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
}

/** Items a spec costs against the budget: itself, plus its artifacts when expanded. */
function specCost(row: SpecRow, expanded: boolean): number {
  return expanded ? 1 + ARTIFACTS.filter((a) => a.present(row)).length : 1;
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
): Built {
  const groupKeys = snapshot.groups.map((g) => part(g.workspaceId));
  const costOf = (gi: number, row: SpecRow) =>
    specCost(row, isExpanded(`${groupKeys[gi]}/${part(row.specDirName)}`));
  const demands = snapshot.groups.map((g, gi) => g.specs.reduce((sum, row) => sum + costOf(gi, row), 0));
  const total = snapshot.groups.length + demands.reduce((a, b) => a + b, 0);
  // Under the cap nothing is cut. Over it, each group keeps a slot for its group row and its note.
  const allot =
    total <= limit ? demands : allotments(demands, limit - 2 * snapshot.groups.length);

  let hiddenSpecs = 0;
  const items = snapshot.groups.map((group, gi) => {
    const groupKey = groupKeys[gi];
    let used = 0;
    const specs: TreeNode[] = [];
    for (const row of group.specs) {
      const specKey = `${groupKey}/${part(row.specDirName)}`;
      const expanded = isExpanded(specKey);
      const full = specCost(row, expanded);
      // A spec that no longer fits with its artifacts is still shown, collapsed, if one slot is left.
      const showOpen = expanded && used + full <= allot[gi];
      if (!showOpen && used + 1 > allot[gi]) break;
      used += showOpen ? full : 1;
      const spec: TreeNode = { key: specKey, label: specLabel(row), description: specDescription(row) };
      if (showOpen) {
        spec.children = ARTIFACTS.filter((a) => a.present(row)).map((a) => {
          const node: TreeNode = { key: `${specKey}/${a.artifact}`, label: a.file };
          onNode(node, {
            kind: "artifact",
            workspaceId: group.workspaceId,
            specDirName: row.specDirName,
            artifact: a.artifact,
          });
          return node;
        });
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
    if (specs.length > 0) node.children = specs;
    onNode(node, { kind: "group", workspaceId: group.workspaceId });
    return node;
  });
  return { items, hiddenSpecs };
}

/**
 * One group per worktree (always carrying its specs), one parent per spec, one leaf per existing
 * artifact. Order is the worker's. Specs are lazy: a spec whose key is not in `expanded` has
 * `hasChildren: true` and no `children`; the panel keeps the open keys (from `onToggle`) and passes
 * them back. Over `MAX_TREE_ITEMS` the tail of each group is cut (fair share per group) and the
 * group ends in a disabled `… N more specs not shown` note; `clipped` and `hiddenSpecs` say so.
 */
export function buildTree(snapshot: SpecsListResponse, expanded: ReadonlySet<string> = new Set()): TreeResult {
  const { items, hiddenSpecs } = build(snapshot, (key) => expanded.has(key), MAX_TREE_ITEMS, () => undefined);
  return { items, clipped: hiddenSpecs > 0, hiddenSpecs };
}

/**
 * Node key -> what it stands for, for the press handler (T027). The map covers EVERY possible key
 * (every group, spec and artifact, nothing clipped, nothing lazy): a press only arrives from a
 * visible key, and the "more" notes are disabled so they have no entry.
 */
export function buildActions(snapshot: SpecsListResponse): ReadonlyMap<string, NodeTarget> {
  const targets = new Map<string, NodeTarget>();
  build(snapshot, () => true, Infinity, (node, target) => targets.set(node.key, target));
  return targets;
}
