import { expect } from "chai";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  CLIPPED_NOTICE,
  MAX_TREE_BYTES,
  MAX_TREE_ITEMS,
  TASKS_CLIPPED_NOTICE,
  TASK_ICONS,
  TRUNCATED_NOTICE,
  buildActions,
  buildTree,
  screenOf,
  viewState,
  type TreeNode,
  type TreeResult,
} from "../../src/panelModel";
import * as fixtures from "../../src/panelFixtures";
import type { SpecRow, SpecsListResponse, TaskRow, WorktreeGroup } from "../../src/protocol";

// Synthetic data only. T007: the task leaves of an open spec (icon, label, description, key, target).

function row(overrides: Partial<SpecRow> = {}): SpecRow {
  return {
    specDirName: "0002-widget",
    specId: "0002",
    title: "Widget",
    status: "approved",
    pipelineState: "implementing",
    tasksDone: 0,
    tasksTotal: 0,
    openClarifications: 0,
    hasPlan: true,
    hasTasks: true,
    ...overrides,
  };
}

function group(overrides: Partial<WorktreeGroup> = {}): WorktreeGroup {
  return { workspaceId: "ws-main", name: "demo", branch: "main", current: false, remote: false, specs: [], ...overrides };
}

function snap(groups: WorktreeGroup[]): SpecsListResponse {
  return { epoch: "test-run", rev: 1, groups, truncated: false };
}

function task(id: string, title: string, status: TaskRow["status"]): TaskRow {
  return { id, title, status };
}

const STATUSES: TaskRow["status"][] = ["pending", "in_progress", "blocked", "done", "unknown"];

/** The single spec of `snap([group({ specs: [row] })])` is `ws-main/0002-widget`. */
const SPEC_KEY = "ws-main/0002-widget";

function drawn(tasks: unknown, opts: { open?: boolean; extra?: Partial<SpecRow> } = {}): TreeNode[] {
  const s = snap([group({ specs: [row({ tasks: tasks as TaskRow[], ...opts.extra })] })]);
  const tree = buildTree(s, new Set(opts.open === false ? [] : [SPEC_KEY]));
  const spec = tree.items[0].children![0];
  return (spec.children ?? []).filter((n) => n.key.includes("/t:"));
}

function realIconNames(): string[] | undefined {
  const file = join(__dirname, "../../.orca/types/orca/index.d.ts");
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, "utf8");
  const start = text.indexOf("export type IconName =");
  if (start < 0) return undefined;
  const end = text.indexOf("export type WithChildren", start);
  return [...text.slice(start, end).matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
}

// Copied from `IconName` in .orca/types/orca/index.d.ts, for a clone without the generated typings.
const ICON_NAMES_FALLBACK = [
  "activity", "bar-chart-3", "bell", "blocks", "book", "bot", "bug", "calendar", "cloud", "code", "database",
  "file-text", "flag", "folder", "gauge", "globe", "hammer", "layers", "lightbulb", "package", "plug", "puzzle",
  "rocket", "star", "terminal", "wrench", "zap", "add", "remove", "delete", "edit", "refresh", "search",
  "settings", "check", "close", "info", "warning", "error", "open-external", "copy", "download", "upload",
  "play", "pause", "stop", "more", "expand", "collapse", "next", "filter", "branch", "file", "agent", "link",
];

function allKeys(nodes: readonly TreeNode[]): string[] {
  return nodes.flatMap((n) => [n.key, ...allKeys(n.children ?? [])]);
}

function lone(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = text.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

describe("panel model: task leaves (T007)", () => {
  it("draws five distinct icons, each a real Orca IconName", () => {
    const leaves = drawn(STATUSES.map((s, i) => task(`T00${i + 1}`, `t ${s}`, s)));
    const icons = leaves.map((n) => (n as { icon?: string }).icon);
    expect(icons).to.have.length(5);
    expect(new Set(icons).size).to.equal(5);
    const real = realIconNames() ?? ICON_NAMES_FALLBACK;
    for (const icon of icons) expect(real, String(icon)).to.include(icon);
    expect(TASK_ICONS).to.deep.equal({ pending: "more", in_progress: "play", blocked: "error", done: "check", unknown: "info" });
  });

  it("describes the status in text and never draws unknown with the pending icon", () => {
    const leaves = drawn(STATUSES.map((s, i) => task(`T00${i + 1}`, "x", s)));
    expect(leaves.map((n) => n.description)).to.deep.equal(["pending", "in progress", "blocked", "done", "unknown"]);
    const [pending, , , , unknown] = leaves as (TreeNode & { icon?: string })[];
    expect(unknown.icon).to.equal("info");
    expect(unknown.icon).to.not.equal(pending.icon);
  });

  it("keeps the file order and reads `T001 — title`", () => {
    const leaves = drawn([task("T003", "third", "done"), task("T001", "first", "pending"), task("T002", "second", "blocked")]);
    expect(leaves.map((n) => n.label)).to.deep.equal(["T003 — third", "T001 — first", "T002 — second"]);
  });

  it("draws the leaves after the artifact leaves", () => {
    const s = snap([group({ specs: [row({ tasks: [task("T001", "a", "done")] })] })]);
    const kids = buildTree(s, new Set([SPEC_KEY])).items[0].children![0].children!;
    expect(kids.map((n) => n.key)).to.deep.equal([`${SPEC_KEY}/spec`, `${SPEC_KEY}/plan`, `${SPEC_KEY}/tasks`, `${SPEC_KEY}/t:T001`]);
  });

  it("clamps a 1000-unit label to 256 units without splitting a surrogate pair", () => {
    const emoji = "😀";
    // the id is 255 units + one emoji straddling the cut at 255
    const id = "I".repeat(254) + emoji;
    const [leaf] = drawn([task(id, emoji.repeat(500), "pending")]);
    expect(leaf.label.length).to.be.at.most(256);
    expect(lone(leaf.label)).to.equal(false);
    const [big] = drawn([task("T".repeat(1000), "U".repeat(1000), "done")]);
    expect(big.label.length).to.be.at.most(256);
    expect(big.key.length).to.be.at.most(1024);
    expect(lone(big.key)).to.equal(false);
  });

  it("uses just the id when the title is empty or blank", () => {
    const leaves = drawn([task("T001", "", "done"), task("T002", "   ", "done")]);
    expect(leaves.map((n) => n.label)).to.deep.equal(["T001", "T002"]);
  });

  it("gives equal ids in two worktrees different keys that open ITS tasks.md", () => {
    const a = group({ workspaceId: "ws-a", specs: [row({ tasks: [task("T001", "a", "done")] })] });
    const b = group({ workspaceId: "ws-b", specs: [row({ tasks: [task("T001", "b", "done")] })] });
    const s = snap([a, b]);
    const tree = buildTree(s, new Set(["ws-a/0002-widget", "ws-b/0002-widget"]));
    const leaves = tree.items.map((g) => g.children![0].children!.find((n) => n.key.includes("/t:"))!);
    expect(leaves[0].key).to.not.equal(leaves[1].key);
    const targets = buildActions(s);
    expect(targets.get(leaves[0].key)).to.deep.equal({ kind: "artifact", workspaceId: "ws-a", specDirName: "0002-widget", artifact: "tasks" });
    expect(targets.get(leaves[1].key)).to.deep.equal({ kind: "artifact", workspaceId: "ws-b", specDirName: "0002-widget", artifact: "tasks" });
  });

  it("gives two tasks T001 of one spec distinct keys", () => {
    const leaves = drawn([task("T001", "a", "done"), task("T001", "b", "pending")]);
    expect(leaves).to.have.length(2);
    expect(leaves[0].key).to.not.equal(leaves[1].key);
    const s = snap([group({ specs: [row({ tasks: [task("T001", "a", "done"), task("T001", "b", "pending")] })] })]);
    const targets = buildActions(s);
    for (const l of leaves) expect(targets.get(l.key)).to.include({ kind: "artifact", artifact: "tasks" });
  });

  it("draws no leaf for a collapsed spec, a row without tasks or an empty list", () => {
    expect(drawn([task("T001", "a", "done")], { open: false })).to.deep.equal([]);
    expect(drawn(undefined)).to.deep.equal([]);
    expect(drawn([])).to.deep.equal([]);
    const s = snap([group({ specs: [row({ tasks: [task("T001", "a", "done")] })] })]);
    const collapsed = buildTree(s).items[0].children![0];
    expect(collapsed.children).to.equal(undefined);
    expect(collapsed.hasChildren).to.equal(true);
  });

  it("leaves the `3/5 tasks` counter alone and in step with the leaves", () => {
    const five = [
      task("T001", "a", "done"), task("T002", "b", "done"), task("T003", "c", "done"),
      task("T004", "d", "pending"), task("T005", "e", "in_progress"),
    ];
    const s = snap([group({ specs: [row({ tasksDone: 3, tasksTotal: 5, tasks: five })] })]);
    const spec = buildTree(s, new Set([SPEC_KEY])).items[0].children![0];
    expect(spec.description).to.equal("implementing · 3/5 tasks · approved");
    const leaves = spec.children!.filter((n) => n.key.includes("/t:"));
    expect(leaves).to.have.length(5);
    expect(leaves.filter((n) => n.description === "done")).to.have.length(3);
    const without = buildTree(snap([group({ specs: [row({ tasksDone: 3, tasksTotal: 5 })] })]), new Set([SPEC_KEY])).items[0].children![0];
    expect(without.description).to.equal(spec.description);
  });

  it("never throws on hostile rows and draws only what it can", () => {
    expect(() => drawn("x")).to.not.throw();
    expect(drawn("x")).to.deep.equal([]);
    expect(drawn({ length: 3 })).to.deep.equal([]);
    const leaves = drawn([
      task("T001", "ok", "bogus" as TaskRow["status"]),
      null,
      { title: "no id", status: "done" },
      { id: "T003", status: "done" },
      { id: 7, title: "numeric", status: "done" },
      { id: "T005", title: "ok", status: "done" },
    ]) as (TreeNode & { icon?: string })[];
    const first = leaves.find((n) => n.label === "T001 — ok")!;
    expect(first.icon).to.equal("info");
    expect(first.description).to.equal("unknown");
    expect(leaves.some((n) => n.label === "T005 — ok")).to.equal(true);
    expect(leaves.length).to.be.at.most(3);
    expect(() => buildActions(snap([group({ specs: [row({ tasks: "x" as unknown as TaskRow[] })] })]))).to.not.throw();
  });

  it("keeps every key of the whole tree unique", () => {
    const tasks = [task("T001", "a", "done"), task("T001", "b", "done"), task("tasks", "c", "done"), task("spec", "d", "done")];
    const s = snap([
      group({ workspaceId: "ws-a", specs: [row({ tasks }), row({ specDirName: "0003-x", specId: "0003", tasks })] }),
      group({ workspaceId: "ws-b", specs: [row({ tasks })] }),
    ]);
    const tree = buildTree(s, new Set(["ws-a/0002-widget", "ws-a/0003-x", "ws-b/0002-widget"]));
    const keys = allKeys(tree.items);
    expect(new Set(keys).size).to.equal(keys.length);
    expect(keys.filter((k) => k.includes("/t:"))).to.have.length(12);
    const targets = buildActions(s);
    for (const key of keys) expect(targets.has(key), key).to.equal(true);
  });
  describe("budget: an open spec pays for its task leaves (and the cap bounds them)", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => task(`T${i + 1}`, "t", "pending"));
    /** `count` open specs of 200 tasks each (the most the worker sends), all in one group. */
    const draw = (count: number) => {
      const specs = Array.from({ length: count }, (_, i) =>
        row({ specDirName: `${String(i + 1).padStart(4, "0")}-x`, specId: String(i + 1), tasksTotal: 200, tasks: many(200) }),
      );
      const s = snap([group({ specs })]);
      const tree = buildTree(s, new Set(specs.map((r) => `ws-main/${r.specDirName}`)));
      return { tree, nodes: allKeys(tree.items).length, spec: tree.items[0].children![0] };
    };

    it("one spec with 200 tasks draws all of them, no note, and stays open", () => {
      const { tree, nodes, spec } = draw(1);
      expect(nodes).to.equal(1 + 1 + 3 + 200);
      expect(tree.open.size).to.equal(1);
      expect(spec.children!.filter((n) => n.key.includes("/t:"))).to.have.length(200);
      expect(spec.children!.some((n) => n.key.endsWith("/%tasksmore"))).to.equal(false);
    });

    it("9 specs of 200 tasks still draw 200 each (1 + 9 x 204 = 1837 items)", () => {
      const { tree, nodes } = draw(9);
      expect(nodes).to.equal(1 + 9 * 204);
      expect(tree.hiddenTasks).to.equal(0);
    });

    it("10 specs would need 2041 items: the cap shrinks (to 184) and no spec closes or is cut", () => {
      const { tree, nodes } = draw(10);
      expect(nodes).to.be.at.most(MAX_TREE_ITEMS);
      expect(tree.open.size).to.equal(10);
      expect(tree.hiddenSpecs).to.equal(0);
      expect(specsOf(tree).map((sp) => sp.leaves.length)).to.deep.equal(new Array(10).fill(184));
    });

    it("500 open specs: tasks off (taskCap 0 already costs 2501 items) and the 0037 cut stands", () => {
      const { tree, nodes } = draw(500);
      expect(nodes).to.be.at.most(MAX_TREE_ITEMS);
      expect(tree.hiddenSpecs).to.be.greaterThan(0);
      expect(allKeys(tree.items).some((k) => k.includes("/t:"))).to.equal(false);
    });
  });

  it("draws unknown with the info icon for any status that is not one of ours", () => {
    const hostile: unknown[] = ["constructor", "toString", "__proto__", "hasOwnProperty", 5, null, undefined, {}, [], "PENDING", " done", ""];
    const leaves = drawn(hostile.map((status, i) => ({ id: `T${i + 1}`, title: "x", status }))) as (TreeNode & { icon?: string })[];
    expect(leaves).to.have.length(hostile.length);
    for (const leaf of leaves) {
      expect(leaf.icon, leaf.label).to.equal("info");
      expect(leaf.description, leaf.label).to.equal("unknown");
    }
  });

  it("escapes the task id in the key: unique, every key in buildActions, within 1024, no lone surrogate", () => {
    const longEmoji = "k".repeat(290) + "😀" + "z".repeat(5000); // the emoji straddles the key cut
    const ids = ["a/b", "%", "t:x", "T001%dup2", "T001", "T001", "T001", "k".repeat(5000), longEmoji, "%00", "", "spec"];
    const tasks = ids.map((id) => task(id, "x", "done"));
    const s = snap([group({ specs: [row({ tasks })] })]);
    const tree = buildTree(s, new Set([SPEC_KEY]));
    const keys = allKeys(tree.items);
    expect(new Set(keys).size).to.equal(keys.length);
    const targets = buildActions(s);
    for (const key of keys) {
      expect(targets.has(key), key.slice(0, 40)).to.equal(true);
      expect(key.length).to.be.at.most(1024);
      expect(lone(key)).to.equal(false);
    }
    const leafKeys = keys.filter((k) => k.startsWith(`${SPEC_KEY}/t:`));
    expect(leafKeys).to.have.length(ids.filter((id) => id !== "").length);
    // the raw separator never comes out of an id: a leaf key has exactly one more segment than its spec
    for (const key of leafKeys) expect(key.split("/")).to.have.length(3);
    expect(leafKeys.slice(0, 3)).to.deep.equal([`${SPEC_KEY}/t:a%2Fb`, `${SPEC_KEY}/t:%25`, `${SPEC_KEY}/t:t:x`]);
  });

  it("draws no leaf with an empty id (it would have an empty or ` — title` label)", () => {
    const leaves = drawn([task("", "   ", "done"), task("", "title", "done"), task("T002", "ok", "done")]);
    expect(leaves.map((n) => n.label)).to.deep.equal(["T002 — ok"]);
    for (const leaf of drawn([task("", "", "pending"), task("T1", "", "pending")])) expect(leaf.label).to.not.equal("");
  });
});

// ---------------------------------------------------------------------------------------------
// T008: `taskCap`. Tasks are cut before specs: base without tasks, then the largest cap that fits.
// ---------------------------------------------------------------------------------------------

/** What Orca meters: UTF-8 bytes of the JSON of the items plus the `expanded` keys (as `treeBytes` does). */
function bytesOf(tree: TreeResult): number {
  const expanded = [...tree.items.map((g) => g.key), ...tree.open];
  return Buffer.byteLength(JSON.stringify(tree.items)) + Buffer.byteLength(JSON.stringify(expanded));
}

function nodeCount(tree: TreeResult): number {
  return allKeys(tree.items).length;
}

const manyTasks = (n: number, title = "t") => Array.from({ length: n }, (_, i) => task(`T${i + 1}`, title, "pending"));

function specRow(i: number, overrides: Partial<SpecRow> = {}): SpecRow {
  const n = String(i + 1).padStart(4, "0");
  return row({ specDirName: `${n}-thing`, specId: n, title: `Thing ${n}`, ...overrides });
}

/** Every spec of every group open. */
function openAll(s: SpecsListResponse): Set<string> {
  return new Set(s.groups.flatMap((g) => g.specs.map((r) => `${g.workspaceId}/${r.specDirName}`)));
}

const isTaskLeaf = (n: TreeNode) => /\/t:/.test(n.key);
const isNote = (n: TreeNode) => n.key.endsWith("/%tasksmore");

/** Per open spec: the task leaves and the note, in the tree order. */
function specsOf(tree: TreeResult): { key: string; leaves: TreeNode[]; note?: TreeNode }[] {
  return tree.items.flatMap((g) =>
    (g.children ?? [])
      .filter((s) => s.children)
      .map((s) => ({ key: s.key, leaves: s.children!.filter(isTaskLeaf), note: s.children!.find(isNote) })),
  );
}

describe("panel model: taskCap (T008)", () => {
  function bigScene(): SpecsListResponse {
    const groups = Array.from({ length: 5 }, (_, gi) =>
      group({
        workspaceId: `ws-${gi}`,
        name: `demo-${gi}`,
        specs: Array.from({ length: 60 }, (_, i) => specRow(i, { tasksTotal: 40, tasksDone: 0, tasks: manyTasks(40) })),
      }),
    );
    return snap(groups);
  }

  it("5 worktrees x 60 specs x 40 tasks: tasks are cut, no spec is, every spec gets the same head and a note", () => {
    const s = bigScene();
    const tree = buildTree(s, openAll(s));
    expect(nodeCount(tree)).to.be.at.most(MAX_TREE_ITEMS);
    expect(bytesOf(tree)).to.be.at.most(MAX_TREE_BYTES);
    expect(tree.hiddenSpecs).to.equal(0);
    expect(tree.clipped).to.equal(false);
    expect(tree.open.size).to.equal(300);
    const specs = specsOf(tree);
    expect(specs).to.have.length(300);
    const cap = specs[0].leaves.length;
    expect(cap).to.be.greaterThan(0);
    expect(cap).to.be.lessThan(40);
    for (const spec of specs) {
      expect(spec.leaves).to.have.length(cap);
      // each spec keeps the HEAD of its list
      expect(spec.leaves.map((l) => l.label)).to.deep.equal(manyTasks(cap).map((t) => `${t.id} — t`));
      expect(spec.note!.label).to.equal(`… ${40 - cap} more tasks not shown`);
      expect(spec.note!.disabled).to.equal(true);
      expect((spec.note as { icon?: string }).icon).to.equal(undefined);
      // the note closes the spec's children
      expect(spec.note).to.equal(tree.items.flatMap((g) => g.children!).find((c) => c.key === spec.key)!.children!.slice(-1)[0]);
    }
    expect(tree.hiddenTasks).to.equal(300 * (40 - cap));
    // the largest cap that fits: one more task per spec would pass 1900 items
    expect(nodeCount(tree) + 300).to.be.greaterThan(MAX_TREE_ITEMS);
  });

  it("keeps all keys of the cut tree unique and every task key in buildActions (cut ones too)", () => {
    const s = bigScene();
    const tree = buildTree(s, openAll(s));
    const keys = allKeys(tree.items);
    expect(new Set(keys).size).to.equal(keys.length);
    const targets = buildActions(s);
    for (const key of keys) {
      if (key.endsWith("/%more") || key.endsWith("/%tasksmore")) expect(targets.has(key)).to.equal(false);
      else expect(targets.has(key), key).to.equal(true);
    }
    // the map is a superset: all 12 000 tasks have an entry, drawn or not
    expect([...targets.keys()].filter((k) => k.includes("/t:"))).to.have.length(12000);
    expect(targets.get("ws-0/0001-thing/t:T40")).to.deep.equal({ kind: "artifact", workspaceId: "ws-0", specDirName: "0001-thing", artifact: "tasks" });
  });

  it("draws the note for a row whose worker cut (tasks 200, tasksTotal 300) even when the cap allows 200", () => {
    const s = snap([group({ specs: [row({ tasksTotal: 300, tasks: manyTasks(200) })] })]);
    const tree = buildTree(s, new Set([SPEC_KEY]));
    const [spec] = specsOf(tree);
    expect(spec.leaves).to.have.length(200);
    expect(spec.note!.label).to.equal("… 100 more tasks not shown");
    expect(tree.hiddenTasks).to.equal(100);
    expect(tree.open.has(SPEC_KEY)).to.equal(true);
  });

  it("draws the note for `tasks: []` with tasksTotal 5 (the worker had no budget left)", () => {
    const s = snap([group({ specs: [row({ tasksTotal: 5, tasks: [] })] })]);
    const tree = buildTree(s, new Set([SPEC_KEY]));
    const [spec] = specsOf(tree);
    expect(spec.leaves).to.have.length(0);
    expect(spec.note!.label).to.equal("… 5 more tasks not shown");
    expect(spec.note!.key).to.equal(`${SPEC_KEY}/%tasksmore`);
    expect(tree.hiddenTasks).to.equal(5);
  });

  it("says `1 more task` in the singular", () => {
    const s = snap([group({ specs: [row({ tasksTotal: 2, tasks: [task("T001", "a", "done")] })] })]);
    const [spec] = specsOf(buildTree(s, new Set([SPEC_KEY])));
    expect(spec.leaves).to.have.length(1);
    expect(spec.note!.label).to.equal("… 1 more task not shown");
  });

  it("draws no note and counts nothing for a row without the `tasks` field (not loaded)", () => {
    const s = snap([group({ specs: [row({ tasksTotal: 5 })] })]);
    const tree = buildTree(s, new Set([SPEC_KEY]));
    const [spec] = specsOf(tree);
    expect(spec.leaves).to.have.length(0);
    expect(spec.note).to.equal(undefined);
    expect(tree.items[0].children![0].children!.map((n) => n.key)).to.deep.equal([`${SPEC_KEY}/spec`, `${SPEC_KEY}/plan`, `${SPEC_KEY}/tasks`]);
    expect(tree.hiddenTasks).to.equal(0);
  });

  it("draws no note when every task is drawn, nor for a collapsed spec", () => {
    const s = snap([group({ specs: [row({ tasksTotal: 3, tasks: manyTasks(3) })] })]);
    const open = buildTree(s, new Set([SPEC_KEY]));
    expect(specsOf(open)[0].note).to.equal(undefined);
    expect(open.hiddenTasks).to.equal(0);
    const closed = buildTree(snap([group({ specs: [row({ tasksTotal: 9, tasks: [] })] })]));
    expect(specsOf(closed)).to.deep.equal([]);
    expect(closed.hiddenTasks).to.equal(0);
  });

  it("guards a hostile tasksTotal (not a safe non-negative integer): it counts as the tasks it has", () => {
    for (const bad of [NaN, Infinity, -4, 2.5, "7", null, undefined, {}, 1e300]) {
      const s = snap([group({ specs: [row({ tasksTotal: bad as unknown as number, tasks: manyTasks(2) })] })]);
      const tree = buildTree(s, new Set([SPEC_KEY]));
      const [spec] = specsOf(tree);
      expect(spec.leaves, String(bad)).to.have.length(2);
      expect(spec.note, String(bad)).to.equal(undefined);
      expect(tree.hiddenTasks, String(bad)).to.equal(0);
    }
  });

  describe("two stages: the base without tasks is what decides", () => {
    it("when the base already cuts specs, tasks stay off and hiddenTasks sums tasksTotal of the open rows that carry `tasks`", () => {
      const specs = Array.from({ length: 3000 }, (_, i) => specRow(i));
      const withTasks = specs.map((r, i) => (i < 4 ? { ...r, tasksTotal: 10 + i, tasks: manyTasks(10) } : i === 4 ? { ...r, tasksTotal: 99 } : r));
      const open = new Set(specs.slice(0, 5).map((r) => `ws-main/${r.specDirName}`));
      const without = buildTree(snap([group({ specs: specs.map((r, i) => (i < 4 ? { ...r, tasksTotal: 10 + i } : i === 4 ? { ...r, tasksTotal: 99 } : r)) })]), open);
      const tree = buildTree(snap([group({ specs: withTasks })]), open);
      expect(without.hiddenSpecs).to.be.greaterThan(0);
      expect(tree.hiddenSpecs).to.equal(without.hiddenSpecs);
      expect(tree.clipped).to.equal(true);
      expect(tree.items).to.deep.equal(without.items);
      expect([...tree.open]).to.deep.equal([...without.open]);
      expect(allKeys(tree.items).filter((k) => k.includes("/t:") || k.endsWith("/%tasksmore"))).to.deep.equal([]);
      // rows 0..3 carry `tasks` (totals 10, 11, 12, 13); row 4 does not (99 is not counted)
      expect(tree.hiddenTasks).to.equal(10 + 11 + 12 + 13);
    });

    it("only counts open specs that were drawn open", () => {
      const specs = Array.from({ length: 3000 }, (_, i) => specRow(i, { tasksTotal: 7, tasks: manyTasks(7) }));
      const asked = new Set([0, 1, 2999].map((i) => `ws-main/${specs[i].specDirName}`));
      const tree = buildTree(snap([group({ specs })]), asked);
      expect(tree.hiddenSpecs).to.be.greaterThan(0);
      expect(tree.open.size).to.equal(2); // 2999 was cut
      expect(tree.hiddenTasks).to.equal(14);
    });

    it("when the base is cut by bytes only, tasks stay off as well", () => {
      const long = "x".repeat(200);
      const specs = Array.from({ length: 1700 }, (_, i) => specRow(i, { title: long, tasksTotal: 3, tasks: manyTasks(3) }));
      const s = snap([group({ specs })]);
      const tree = buildTree(s, new Set([`ws-main/${specs[0].specDirName}`]));
      expect(tree.hiddenSpecs).to.be.greaterThan(0);
      expect(bytesOf(tree)).to.be.at.most(MAX_TREE_BYTES);
      expect(allKeys(tree.items).filter((k) => k.includes("/t:") || k.endsWith("/%tasksmore"))).to.deep.equal([]);
      expect(tree.hiddenTasks).to.equal(3);
    });

    const openSpecs = (count: number) => {
      const specs = Array.from({ length: count }, (_, i) => specRow(i, { tasksTotal: 3, tasks: manyTasks(3) }));
      const s = snap([group({ specs })]);
      return { s, tree: buildTree(s, openAll(s)) };
    };

    it("when not even taskCap 0 fits (one note per open spec overflows), tasks go off again and no spec is cut", () => {
      // base: 1 + 4n = 1601 items; with a note per spec: 1 + 5n = 2001 > 1900
      const { tree } = openSpecs(400);
      expect(tree.hiddenSpecs).to.equal(0);
      expect(tree.open.size).to.equal(400);
      expect(nodeCount(tree)).to.equal(1 + 4 * 400);
      expect(allKeys(tree.items).filter((k) => k.includes("/t:") || k.endsWith("/%tasksmore"))).to.deep.equal([]);
      expect(tree.hiddenTasks).to.equal(1200);
    });

    it("taskCap 0 is the edge: notes only at 379 specs (1896 items), off at 380 (1901)", () => {
      const fit = openSpecs(379).tree;
      expect(nodeCount(fit)).to.equal(1 + 5 * 379);
      expect(specsOf(fit).every((sp) => sp.leaves.length === 0 && sp.note!.label === "… 3 more tasks not shown")).to.equal(true);
      expect(fit.hiddenTasks).to.equal(379 * 3);
      const off = openSpecs(380).tree;
      expect(nodeCount(off)).to.equal(1 + 4 * 380);
      expect(specsOf(off).every((sp) => !sp.note && sp.leaves.length === 0)).to.equal(true);
      expect(off.hiddenTasks).to.equal(380 * 3);
      expect(off.hiddenSpecs).to.equal(0);
    });

    it("never cuts a spec, nor closes an open one, to make room for tasks", () => {
      for (const n of [100, 200, 300, 360, 379]) {
        const { tree } = openSpecs(n);
        expect(tree.hiddenSpecs, `n=${n}`).to.equal(0);
        expect(tree.open.size, `n=${n}`).to.equal(n);
        expect(nodeCount(tree), `n=${n}`).to.be.at.most(MAX_TREE_ITEMS);
      }
    });
  });

  it("is monotone: the number of tasks per spec never grows as the load grows (same for every spec)", () => {
    let previous = Infinity;
    for (const count of [5, 20, 60, 100, 150, 200, 250, 300, 350, 379, 380, 474]) {
      const specs = Array.from({ length: count }, (_, i) => specRow(i, { tasksTotal: 12, tasks: manyTasks(12) }));
      const s = snap([group({ specs })]);
      const tree = buildTree(s, openAll(s));
      const perSpec = specsOf(tree).map((sp) => sp.leaves.length);
      expect(new Set(perSpec).size, `count=${count}`).to.equal(1);
      expect(perSpec[0], `count=${count}`).to.be.at.most(previous);
      previous = perSpec[0];
      expect(tree.hiddenSpecs).to.equal(0);
      expect(nodeCount(tree)).to.be.at.most(MAX_TREE_ITEMS);
    }
    expect(previous).to.equal(0);
  });

  it("finds the exact largest cap: 10 specs x 200 tasks (total 200) draws 184 + a note, 185 would be 1901", () => {
    const specs = Array.from({ length: 10 }, (_, i) => specRow(i, { tasksTotal: 200, tasks: manyTasks(200) }));
    const s = snap([group({ specs })]);
    const tree = buildTree(s, openAll(s));
    expect(specsOf(tree).map((sp) => sp.leaves.length)).to.deep.equal(new Array(10).fill(184));
    expect(specsOf(tree)[0].note!.label).to.equal("… 16 more tasks not shown");
    expect(nodeCount(tree)).to.equal(1 + 10 * (4 + 184 + 1));
    expect(tree.hiddenTasks).to.equal(160);
  });

  it("fills 1900 items exactly with a fully drawn list: no note is paid for when tasksTotal == drawn", () => {
    // 1 group + 1 open spec (1 + 3 artifacts + 200 leaves) + 1695 collapsed specs = 1900
    const specs = [specRow(0, { tasksTotal: 200, tasks: manyTasks(200) }), ...Array.from({ length: 1695 }, (_, i) => specRow(i + 1))];
    const tree = buildTree(snap([group({ specs })]), new Set(["ws-main/0001-thing"]));
    expect(nodeCount(tree)).to.equal(MAX_TREE_ITEMS);
    expect(tree.hiddenSpecs).to.equal(0);
    expect(specsOf(tree)[0].leaves).to.have.length(200);
    expect(specsOf(tree)[0].note).to.equal(undefined);
  });

  it("cuts the tasks of the open spec, not the collapsed specs behind it", () => {
    // base 1 + 4 + 1750 = 1755: room for 144 leaves + a note (1 + 4 + 144 + 1 + 1750 = 1900), not for 200
    const specs = [specRow(0, { tasksTotal: 200, tasks: manyTasks(200) }), ...Array.from({ length: 1750 }, (_, i) => specRow(i + 1))];
    const tree = buildTree(snap([group({ specs })]), new Set(["ws-main/0001-thing"]));
    expect(tree.hiddenSpecs).to.equal(0);
    expect(tree.clipped).to.equal(false);
    expect(nodeCount(tree)).to.equal(MAX_TREE_ITEMS);
    expect(specsOf(tree)[0].leaves).to.have.length(144);
    expect(specsOf(tree)[0].note!.label).to.equal("… 56 more tasks not shown");
    expect(tree.hiddenTasks).to.equal(56);
  });

  it("draws every task, no note, when everything fits (and never more than 200 per spec)", () => {
    const small = snap([group({ specs: [specRow(0, { tasksTotal: 30, tasks: manyTasks(30) }), specRow(1, { tasksTotal: 3, tasks: manyTasks(3) })] })]);
    const t = buildTree(small, openAll(small));
    expect(specsOf(t).map((sp) => [sp.leaves.length, sp.note])).to.deep.equal([[30, undefined], [3, undefined]]);
    expect(t.hiddenTasks).to.equal(0);
    const huge = snap([group({ specs: [row({ tasksTotal: 0, tasks: manyTasks(1800) })] })]);
    const h = buildTree(huge, new Set([SPEC_KEY]));
    expect(specsOf(h)[0].leaves).to.have.length(200);
    expect(specsOf(h)[0].note!.label).to.equal("… 1600 more tasks not shown");
    expect(h.hiddenTasks).to.equal(1600);
  });

  it("keeps the byte budget: long titles hit 400 KiB before 1900 items, the cap shrinks and no spec is cut", () => {
    const title = "w".repeat(250);
    const specs = Array.from({ length: 25 }, (_, i) => specRow(i, { tasksTotal: 60, tasks: manyTasks(60, title) }));
    const s = snap([group({ specs })]);
    const tree = buildTree(s, openAll(s));
    expect(nodeCount(tree)).to.be.lessThan(MAX_TREE_ITEMS - 200); // the items alone would have allowed all 60
    expect(bytesOf(tree)).to.be.at.most(MAX_TREE_BYTES);
    expect(tree.hiddenSpecs).to.equal(0);
    const cap = specsOf(tree)[0].leaves.length;
    expect(cap).to.be.greaterThan(0);
    expect(cap).to.be.lessThan(60);
    for (const sp of specsOf(tree)) expect(sp.leaves).to.have.length(cap);
    // maximal: one more task per spec (about 350 bytes a leaf) would pass the budget
    const leaf = specsOf(tree)[0].leaves[0];
    expect(bytesOf(tree) + 25 * (Buffer.byteLength(JSON.stringify(leaf)) + 1)).to.be.greaterThan(MAX_TREE_BYTES);
    expect(tree.hiddenTasks).to.equal(25 * (60 - cap));
  });

  it("keeps the 0037 scenes byte for byte when no row carries `tasks`", () => {
    // sha1 of JSON.stringify({ items, clipped, hiddenSpecs, open }) taken BEFORE T008, per fixture, collapsed and all open
    const frozen: Record<string, string> = {
      "list collapsed": "e82ead06d47fbc604b133328c540c178e8d3bd4b",
      "list open": "4c3d7af8892975e75a261d609d35cec1d2171858",
      "empty collapsed": "d20f5cedef584556989283d9b25eeae177f20701",
      "empty open": "d20f5cedef584556989283d9b25eeae177f20701",
      "remote collapsed": "1bfd74890ebf56e13d90bd020ba6e0bca0135890",
      "remote open": "1bfd74890ebf56e13d90bd020ba6e0bca0135890",
      "remoteOutOfFocus collapsed": "794a9828ecbd18182f8eaf244103b6f1cd5fa343",
      "remoteOutOfFocus open": "b4ac90e2b7334b677f2248dd262009861310e1cb",
      "truncated collapsed": "e82ead06d47fbc604b133328c540c178e8d3bd4b",
      "truncated open": "4c3d7af8892975e75a261d609d35cec1d2171858",
      "huge collapsed": "a391297080a4d7df71724883e77ee767fe3f6deb",
      "huge open": "d9c848abaa70f479375c9aaf166f12e1583f3a19",
      "hugeLongTitles collapsed": "7c0c22844bef7766d95d354683ae4866a91f33a0",
      "hugeLongTitles open": "ece7490f47488c2522fe9c0d9fa96c39056977c0",
      "restarted collapsed": "e82ead06d47fbc604b133328c540c178e8d3bd4b",
      "restarted open": "4c3d7af8892975e75a261d609d35cec1d2171858",
    };
    const seen: string[] = [];
    for (const [name, value] of Object.entries(fixtures)) {
      if (typeof value !== "object" || value === null || !("groups" in value)) continue;
      const s = value as SpecsListResponse;
      // 0039 fixtures carry `tasks` on purpose: their own tests are in panelCheck.spec.ts.
      if (s.groups.some((g) => g.specs.some((r) => r.tasks !== undefined))) continue;
      for (const [label, expanded] of [["collapsed", new Set<string>()], ["open", openAll(s)]] as const) {
        const t = buildTree(s, expanded);
        expect(t.hiddenTasks, `${name} ${label}`).to.equal(0);
        const json = JSON.stringify({ items: t.items, clipped: t.clipped, hiddenSpecs: t.hiddenSpecs, open: [...t.open] });
        expect(createHash("sha1").update(json).digest("hex"), `${name} ${label}`).to.equal(frozen[`${name} ${label}`]);
        seen.push(`${name} ${label}`);
      }
    }
    expect(seen.sort()).to.deep.equal(Object.keys(frozen).sort());
  });
});

// ---------------------------------------------------------------------------------------------
// T009: the panel says, in a fixed sentence, that some tasks are not shown (Story 4, criterion #4).
// ---------------------------------------------------------------------------------------------

describe("panel model: TASKS_CLIPPED_NOTICE (T009)", () => {
  const SECRET = "sk-live-SECRET-9f3a";

  /** 5 worktrees x 60 open specs x 40 tasks: tasks are cut, no spec is (see T008). */
  function cutTasks(truncated = false, title = "Thing"): { s: SpecsListResponse; open: Set<string> } {
    const groups = Array.from({ length: 5 }, (_, gi) =>
      group({
        workspaceId: `ws-${gi}`,
        name: `demo-${gi}`,
        specs: Array.from({ length: 60 }, (_, i) =>
          specRow(i, { title: `${title} ${i}`, tasksTotal: 40, tasks: manyTasks(40, `${title} task`) }),
        ),
      }),
    );
    const s = { ...snap(groups), truncated };
    return { s, open: openAll(s) };
  }

  /** The base cuts specs (3000 rows): stage 1 turns tasks off and `hiddenTasks` counts the open rows that carry the field. */
  function cutSpecsAndTasks(truncated = false): { s: SpecsListResponse; open: Set<string> } {
    const specs = Array.from({ length: 3000 }, (_, i) => specRow(i, i < 3 ? { tasksTotal: 9, tasks: manyTasks(9) } : {}));
    const s = { ...snap([group({ specs })]), truncated };
    return { s, open: new Set(specs.slice(0, 3).map((r) => `ws-main/${r.specDirName}`)) };
  }

  const alertTexts = (state: ReturnType<typeof viewState>) => screenOf(state).alerts.map((a) => a.text);

  it("is one fixed sentence, with no digit, id, title or path", () => {
    expect(TASKS_CLIPPED_NOTICE).to.equal("Some tasks are not shown");
    expect(TASKS_CLIPPED_NOTICE).to.not.match(/\d|\/|`/);
  });

  it("hiddenTasks > 0 -> the tree is still there and carries the notice", () => {
    const { s, open } = cutTasks();
    const state = viewState(s, undefined, open);
    if (state.kind !== "tree") throw new Error(`expected tree, got ${state.kind}`);
    expect(state.tree.hiddenTasks).to.be.greaterThan(0);
    expect(state.tree).to.deep.equal(buildTree(s, open));
    expect(state.tree.items).to.have.length(5);
    expect(state.notices).to.deep.equal([TASKS_CLIPPED_NOTICE]);
  });

  it("hiddenTasks 0 -> no notice, whether the rows carry tasks or not", () => {
    const fit = snap([group({ specs: [row({ tasksTotal: 2, tasks: manyTasks(2) })] })]);
    const none = snap([group({ specs: [row({ tasksTotal: 2 })] })]);
    for (const s of [fit, none]) {
      const state = viewState(s, undefined, new Set([SPEC_KEY]));
      if (state.kind !== "tree") throw new Error("expected tree");
      expect(state.tree.hiddenTasks).to.equal(0);
      expect(state.notices).to.deep.equal([]);
      expect(alertTexts(state)).to.deep.equal([]);
    }
  });

  it("the host cut plus hidden tasks -> truncated carries [TRUNCATED, TASKS]", () => {
    const { s, open } = cutTasks(true);
    const state = viewState(s, undefined, open);
    if (state.kind !== "truncated") throw new Error(`expected truncated, got ${state.kind}`);
    expect(state.tree.hiddenTasks).to.be.greaterThan(0);
    expect(state.notices).to.deep.equal([TRUNCATED_NOTICE, TASKS_CLIPPED_NOTICE]);
  });

  it("clipped specs plus hidden tasks (the base cut, tasks off) -> [CLIPPED, TASKS]", () => {
    const { s, open } = cutSpecsAndTasks();
    const state = viewState(s, undefined, open);
    if (state.kind !== "tree") throw new Error(`expected tree, got ${state.kind}`);
    expect(state.tree.clipped).to.equal(true);
    expect(state.tree.hiddenTasks).to.equal(27);
    expect(state.notices).to.deep.equal([CLIPPED_NOTICE, TASKS_CLIPPED_NOTICE]);
  });

  it("truncated, clipped specs AND hidden tasks -> [TRUNCATED, CLIPPED, TASKS], in that order, no repeats", () => {
    const { s, open } = cutSpecsAndTasks(true);
    const state = viewState(s, undefined, open);
    if (state.kind !== "truncated") throw new Error(`expected truncated, got ${state.kind}`);
    expect(state.notices).to.deep.equal([TRUNCATED_NOTICE, CLIPPED_NOTICE, TASKS_CLIPPED_NOTICE]);
    expect(new Set(state.notices).size).to.equal(3);
  });

  it("calling viewState again neither duplicates the notice nor mutates the input", () => {
    const { s, open } = cutTasks();
    const before = JSON.stringify(s);
    const first = viewState(s, undefined, open);
    const second = viewState(s, undefined, open);
    const third = viewState(s, undefined, open);
    for (const state of [first, second, third]) {
      if (state.kind !== "tree") throw new Error("expected tree");
      expect(state.notices.filter((n) => n === TASKS_CLIPPED_NOTICE)).to.have.length(1);
    }
    expect(second).to.deep.equal(first);
    expect(JSON.stringify(s)).to.equal(before);
  });

  it("screenOf shows it as a warning alert, for tree and for truncated, after the other notices", () => {
    const tree = cutTasks();
    expect(screenOf(viewState(tree.s, undefined, tree.open)).alerts).to.deep.equal([{ tone: "warning", text: TASKS_CLIPPED_NOTICE }]);
    const cut = cutTasks(true);
    expect(screenOf(viewState(cut.s, undefined, cut.open)).alerts).to.deep.equal([
      { tone: "warning", text: TRUNCATED_NOTICE },
      { tone: "warning", text: TASKS_CLIPPED_NOTICE },
    ]);
    const all = cutSpecsAndTasks(true);
    expect(screenOf(viewState(all.s, undefined, all.open)).alerts.map((a) => a.text)).to.deep.equal([
      TRUNCATED_NOTICE,
      CLIPPED_NOTICE,
      TASKS_CLIPPED_NOTICE,
    ]);
    // the open error keeps the list and its notice underneath
    const failed = screenOf(viewState(tree.s, "missing", tree.open));
    expect(failed.alerts.map((a) => a.tone)).to.deep.equal(["danger", "warning"]);
    expect(failed.alerts[1].text).to.equal(TASKS_CLIPPED_NOTICE);
  });

  it("never echoes a title, id or path, even when the specs and tasks are hostile", () => {
    const { s, open } = cutTasks(false, SECRET);
    for (const g of s.groups) g.name = SECRET;
    const state = viewState(s, undefined, open);
    if (state.kind !== "tree") throw new Error("expected tree");
    expect(state.tree.hiddenTasks).to.be.greaterThan(0);
    expect(JSON.stringify(state.tree.items)).to.include(SECRET); // the secret is in the tree, where it belongs
    expect(state.notices).to.deep.equal([TASKS_CLIPPED_NOTICE]);
    for (const text of alertTexts(state)) expect(text).to.not.include(SECRET);
    expect(JSON.stringify(screenOf(state).alerts)).to.not.include(SECRET);
  });
});
