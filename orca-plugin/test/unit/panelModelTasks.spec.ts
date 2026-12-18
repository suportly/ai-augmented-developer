import { expect } from "chai";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_TREE_ITEMS, TASK_ICONS, buildActions, buildTree, type TreeNode } from "../../src/panelModel";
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
  describe("budget: an open spec pays for its task leaves", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => task(`T${i + 1}`, "t", "pending"));
    const draw = (n: number) => {
      const tree = buildTree(snap([group({ specs: [row({ tasks: many(n) })] })]), new Set([SPEC_KEY]));
      return { tree, nodes: allKeys(tree.items).length, spec: tree.items[0].children![0] };
    };

    it("1800 tasks stay open and the tree is within MAX_TREE_ITEMS", () => {
      const { tree, nodes, spec } = draw(1800);
      expect(nodes).to.be.at.most(MAX_TREE_ITEMS);
      expect(tree.open.has(SPEC_KEY)).to.equal(true);
      expect(spec.children!.filter((n) => n.key.includes("/t:"))).to.have.length(1800);
    });

    it("1895 tasks fill the budget exactly (1900 nodes) and stay open", () => {
      const { tree, nodes } = draw(1895);
      expect(nodes).to.equal(MAX_TREE_ITEMS);
      expect(tree.open.has(SPEC_KEY)).to.equal(true);
    });

    it("1896 tasks no longer fit: the spec comes back collapsed (N is added to the cost)", () => {
      const { tree, nodes, spec } = draw(1896);
      expect(nodes).to.be.at.most(MAX_TREE_ITEMS);
      expect(tree.open.has(SPEC_KEY)).to.equal(false);
      expect(spec.hasChildren).to.equal(true);
      expect(spec.children).to.equal(undefined);
    });

    it("2000 tasks: collapsed and lazy, not in `open`, tree within MAX_TREE_ITEMS", () => {
      const { tree, nodes, spec } = draw(2000);
      expect(nodes).to.be.at.most(MAX_TREE_ITEMS);
      expect(tree.open.has(SPEC_KEY)).to.equal(false);
      expect(spec.hasChildren).to.equal(true);
      expect(spec.children).to.equal(undefined);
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
