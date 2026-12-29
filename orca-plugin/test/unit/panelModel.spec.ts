import { expect } from "chai";
import { INITIAL_UI, MAX_TREE_BYTES, MAX_TREE_ITEMS, buildActions, buildTree, shownExpanded, type TreeNode } from "../../src/panelModel";
import type { SpecRow, SpecsListResponse, WorktreeGroup } from "../../src/protocol";
import { ORCA_LANE_MAX_BYTES, ORCA_MAX_TREE_BYTES, laneBytes, parserBytes, utf8, wellFormed } from "./orcaMeter";

// Synthetic data only. The view model is pure: no `orca` import, no I/O.

function row(overrides: Partial<SpecRow> = {}): SpecRow {
  return {
    specDirName: "0002-widget",
    specId: "0002",
    title: "Widget",
    status: "approved",
    pipelineState: "spec → plan → tasks",
    tasksDone: 0,
    tasksTotal: 4,
    openClarifications: 0,
    hasPlan: true,
    hasTasks: true,
    ...overrides,
  };
}

function group(overrides: Partial<WorktreeGroup> = {}): WorktreeGroup {
  return {
    workspaceId: "ws-main",
    name: "demo",
    branch: "main",
    current: false,
    remote: false,
    specs: [],
    ...overrides,
  };
}

function snapshot(groups: WorktreeGroup[]): SpecsListResponse {
  return { epoch: "test-run", rev: 1, groups, truncated: false };
}

/** Two worktrees, three specs; the second worktree is in focus and holds the current feature. */
function twoWorktrees(): SpecsListResponse {
  return snapshot([
    group({
      workspaceId: "ws-main",
      name: "demo",
      branch: "main",
      specs: [
        row({
          specDirName: "0013-gadget",
          specId: "0013",
          title: "Gadget",
          status: "approved",
          pipelineState: "implementing",
          tasksDone: 3,
          tasksTotal: 5,
          openClarifications: 2,
        }),
        row({
          specDirName: "0012-sprocket",
          specId: "0012",
          title: "Sprocket",
          status: "draft",
          pipelineState: "spec",
          tasksDone: 0,
          tasksTotal: 0,
          hasPlan: false,
          hasTasks: false,
        }),
      ],
    }),
    group({
      workspaceId: "ws-wt",
      name: "demo-wt",
      branch: "feature/0013-gadget",
      current: true,
      specs: [
        row({
          specDirName: "0013-gadget",
          specId: "0013",
          title: "Gadget",
          pipelineState: "spec → plan",
          tasksDone: 0,
          tasksTotal: 0,
          hasPlan: true,
          hasTasks: false,
          branch: "feature/0013-gadget",
          current: true,
        }),
      ],
    }),
  ]);
}

/** Every spec expanded, so the artifact leaves are present (the lazy default hides them). */
function openTree(snap: SpecsListResponse): TreeNode[] {
  const keys = [...buildActions(snap)].filter(([, t]) => t.kind === "spec").map(([k]) => k);
  return buildTree(snap, new Set(keys)).items;
}

function flatten(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children ?? [])]);
}

function find(nodes: readonly TreeNode[], key: string): TreeNode {
  const hit = flatten(nodes).find((n) => n.key === key);
  if (!hit) throw new Error(`no node with key ${key}`);
  return hit;
}

describe("buildTree", () => {
  it("builds one group per worktree with name and branch in the label", () => {
    const tree = openTree(twoWorktrees());
    expect(tree.map((g) => g.key)).to.deep.equal(["ws-main", "ws-wt"]);
    expect(tree[0].label).to.equal("demo · main");
    expect(tree[0].children!.map((s) => s.key)).to.deep.equal([
      "ws-main/0013-gadget",
      "ws-main/0012-sprocket",
    ]);
  });

  it("keeps the order given by the worker (it already sorts groups and specs)", () => {
    const tree = openTree(twoWorktrees());
    expect(tree[0].children!.map((s) => s.label)).to.deep.equal([
      "0013 — Gadget",
      "0012 — Sprocket",
    ]);
  });

  it("describes a spec as `<pipeline> · <done>/<total> tasks · <n> open · <status>`", () => {
    const tree = openTree(twoWorktrees());
    // Story 1 scenario 1 (state + "3/5") and scenario 2 (open clarifications).
    expect(find(tree, "ws-main/0013-gadget").description).to.equal("implementing · 3/5 tasks · 2 open · approved");
    // No tasks yet: no counter. No open clarifications: no "open". The status always closes the line.
    expect(find(tree, "ws-main/0012-sprocket").description).to.equal("spec · draft");
  });

  it("omits `open` when there are no open clarifications and keeps the counter", () => {
    const tree = openTree(
      snapshot([group({ specs: [row({ tasksDone: 1, tasksTotal: 4, pipelineState: "implementing" })] })]),
    );
    expect(find(tree, "ws-main/0002-widget").description).to.equal("implementing · 1/4 tasks · approved");
  });

  it("shows `open` without a counter when there are clarifications but no tasks", () => {
    const tree = openTree(
      snapshot([
        group({
          specs: [row({ pipelineState: "spec", tasksTotal: 0, hasPlan: false, hasTasks: false, openClarifications: 1 })],
        }),
      ]),
    );
    expect(find(tree, "ws-main/0002-widget").description).to.equal("spec · 1 open · approved");
  });

  it("always lists spec.md, and plan.md / tasks.md only when they exist", () => {
    const tree = openTree(twoWorktrees());
    const names = (key: string) => find(tree, key).children!.map((c) => c.label);
    expect(names("ws-main/0013-gadget")).to.deep.equal(["spec.md", "plan.md", "tasks.md"]);
    expect(names("ws-main/0012-sprocket")).to.deep.equal(["spec.md"]);
    expect(names("ws-wt/0013-gadget")).to.deep.equal(["spec.md", "plan.md"]);
    const onlyTasks = openTree(snapshot([group({ specs: [row({ hasPlan: false, hasTasks: true })] })]));
    expect(find(onlyTasks, "ws-main/0002-widget").children!.map((c) => c.label)).to.deep.equal([
      "spec.md",
      "tasks.md",
    ]);
  });

  it("keys artifacts as <workspaceId>/<specDirName>/<artifact>", () => {
    const tree = openTree(twoWorktrees());
    expect(find(tree, "ws-main/0013-gadget").children!.map((c) => c.key)).to.deep.equal([
      "ws-main/0013-gadget/spec",
      "ws-main/0013-gadget/plan",
      "ws-main/0013-gadget/tasks",
    ]);
  });

  it("marks the focused worktree and the current spec with ●, and nothing else", () => {
    const tree = openTree(twoWorktrees());
    expect(find(tree, "ws-wt").label).to.equal("● demo-wt · feature/0013-gadget");
    expect(find(tree, "ws-wt/0013-gadget").label).to.equal("● 0013 — Gadget");
    const marked = flatten(tree).filter((n) => n.label.includes("●"));
    expect(marked.map((n) => n.key)).to.deep.equal(["ws-wt", "ws-wt/0013-gadget"]);
  });

  it("keeps keys unique across the whole tree, including the same spec in two worktrees", () => {
    const keys = flatten(openTree(twoWorktrees())).map((n) => n.key);
    expect(new Set(keys).size).to.equal(keys.length);
    expect(keys).to.include("ws-main/0013-gadget");
    expect(keys).to.include("ws-wt/0013-gadget");
  });

  it("escapes `/` and `%` so odd workspace ids and spec names never collide", () => {
    // Unescaped, group "a" + spec "b/spec" would equal group "a/b" + spec "spec" ... and artifact keys too.
    const tree = openTree(
      snapshot([
        group({ workspaceId: "a/b", specs: [row({ specDirName: "0001-x" })] }),
        group({ workspaceId: "a", specs: [row({ specDirName: "b/0001-x" })] }),
        group({ workspaceId: "a%2Fb", specs: [row({ specDirName: "0001-x" })] }),
        group({ workspaceId: "a/b/0001-x" }),
      ]),
    );
    const keys = flatten(tree).map((n) => n.key);
    expect(new Set(keys).size).to.equal(keys.length);
    for (const key of keys) {
      // The only raw `/` left are the separators: group, spec, artifact.
      expect(key.split("/").length).to.be.at.most(3);
    }
  });

  it("shows every known status after the pipeline state, the progress and the open count", () => {
    for (const status of ["draft", "in review", "approved", "implemented", "pr open", "merged"] as const) {
      const tree = openTree(
        snapshot([group({ specs: [row({ status, pipelineState: "implementing", tasksDone: 2, tasksTotal: 6, openClarifications: 1 })] })]),
      );
      expect(find(tree, "ws-main/0002-widget").description, status).to.equal(`implementing · 2/6 tasks · 1 open · ${status}`);
    }
  });

  it("shows the status alone after the pipeline state when there is no progress and nothing open", () => {
    const tree = openTree(snapshot([group({ specs: [row({ status: "pr open", pipelineState: "complete", tasksTotal: 0 })] })]));
    expect(find(tree, "ws-main/0002-widget").description).to.equal("complete · pr open");
  });

  it("does not repeat `unknown` for an unreadable status, and never names a known one as unknown", () => {
    const tree = openTree(
      snapshot([
        group({
          specs: [
            row({ specDirName: "0003-a", status: "unknown", pipelineState: "spec", tasksTotal: 0, parseError: "bad" }),
            row({ specDirName: "0004-b", status: "draft", pipelineState: "spec", tasksTotal: 0 }),
          ],
        }),
      ]),
    );
    expect(find(tree, "ws-main/0003-a").description).to.equal("spec · unknown status (bad)");
    expect(find(tree, "ws-main/0004-b").description).to.not.contain("unknown");
  });

  it("keeps labels and keys free of the status", () => {
    const tree = openTree(snapshot([group({ specs: [row({ status: "implemented" })] })]));
    const spec = find(tree, "ws-main/0002-widget");
    expect(spec.label).to.equal("0002 — Widget");
    expect(spec.key).to.equal("ws-main/0002-widget");
  });

  it("shows a short parseError as the description of an unknown spec", () => {
    const tree = openTree(
      snapshot([
        group({
          specs: [
            row({
              status: "unknown",
              pipelineState: "spec",
              tasksTotal: 0,
              hasPlan: false,
              hasTasks: false,
              parseError: "missing **Status:** header",
            }),
          ],
        }),
      ]),
    );
    const spec = find(tree, "ws-main/0002-widget");
    expect(spec.description).to.equal("spec · unknown status (missing **Status:** header)");
    expect(spec.children!.map((c) => c.label)).to.deep.equal(["spec.md"]);
  });

  it("caps the parseError at 120 characters", () => {
    const tree = openTree(
      snapshot([group({ specs: [row({ status: "unknown", parseError: "x".repeat(500) })] })]),
    );
    const description = find(tree, "ws-main/0002-widget").description!;
    const reason = /unknown status \((.*)\)$/.exec(description)![1];
    expect(reason).to.have.length(120);
    expect(reason.endsWith("…")).to.equal(true);
  });

  it("keeps the pipeline state and progress of an unknown spec, with or without a parseError", () => {
    const tree = openTree(
      snapshot([
        group({
          specs: [
            row({ specDirName: "0003-a", status: "unknown", pipelineState: "implementing", tasksDone: 3, tasksTotal: 5, parseError: "bad header" }),
            row({ specDirName: "0004-b", status: "unknown", pipelineState: "implementing", tasksDone: 1, tasksTotal: 3 }),
          ],
        }),
      ]),
    );
    expect(find(tree, "ws-main/0003-a").description).to.equal("implementing · 3/5 tasks · unknown status (bad header)");
    expect(find(tree, "ws-main/0004-b").description).to.equal("implementing · 1/3 tasks · unknown status");
  });

  it("flattens spaces and line breaks of the parseError", () => {
    const tree = openTree(
      snapshot([group({ specs: [row({ status: "unknown", tasksTotal: 0, parseError: "  line one\n\n  line\ttwo \r\n" })] })]),
    );
    expect(find(tree, "ws-main/0002-widget").description).to.equal("spec → plan → tasks · unknown status (line one line two)");
  });

  it("turns a remote or empty worktree into a group without children", () => {
    const tree = openTree(
      snapshot([group({ workspaceId: "ws-ssh", name: "box", branch: "main", remote: true, specs: [] })]),
    );
    expect(tree).to.have.length(1);
    expect(tree[0].label).to.equal("box · main");
    expect(tree[0].children).to.equal(undefined);
  });

  it("drops the branch from the label when the worktree has none", () => {
    const tree = openTree(snapshot([group({ name: "detached", branch: "" })]));
    expect(tree[0].label).to.equal("detached");
  });

  it("returns an empty tree for a snapshot without groups", () => {
    expect(openTree(snapshot([]))).to.deep.equal([]);
    expect(buildTree(snapshot([]))).to.deep.equal({ items: [], clipped: false, hiddenSpecs: 0, open: new Set(), hiddenTasks: 0 });
    expect(buildActions(snapshot([])).size).to.equal(0);
  });

  it("carries only fields the Orca Tree knows (no extra props on nodes)", () => {
    const allowed = new Set(["key", "label", "description", "disabled", "hasChildren", "children"]);
    for (const node of flatten(openTree(twoWorktrees()))) {
      for (const field of Object.keys(node)) expect(allowed.has(field), field).to.equal(true);
    }
  });

  it("does not mutate the snapshot", () => {
    const input = twoWorktrees();
    const copy = JSON.parse(JSON.stringify(input));
    openTree(input);
    buildTree(input);
    buildActions(input);
    expect(input).to.deep.equal(copy);
  });
});

describe("buildTree: lazy specs", () => {
  it("emits a collapsed spec with hasChildren and no children (Orca loads them on expand)", () => {
    const { items, clipped } = buildTree(twoWorktrees());
    expect(clipped).to.equal(false);
    const spec = find(items, "ws-main/0013-gadget");
    expect(spec.hasChildren).to.equal(true);
    expect(spec.children).to.equal(undefined);
    // Groups always carry their specs.
    expect(items[0].children!.map((s) => s.key)).to.deep.equal(["ws-main/0013-gadget", "ws-main/0012-sprocket"]);
  });

  it("emits children only for the specs whose key is in `expanded`", () => {
    const { items } = buildTree(twoWorktrees(), new Set(["ws-main/0013-gadget"]));
    const open = find(items, "ws-main/0013-gadget");
    expect(open.hasChildren).to.equal(undefined);
    expect(open.children!.map((c) => c.label)).to.deep.equal(["spec.md", "plan.md", "tasks.md"]);
    expect(find(items, "ws-main/0012-sprocket").children).to.equal(undefined);
    expect(find(items, "ws-wt/0013-gadget").children).to.equal(undefined);
  });

  it("never marks an artifact leaf as lazy", () => {
    const { items } = buildTree(twoWorktrees(), new Set(["ws-main/0013-gadget"]));
    for (const leaf of find(items, "ws-main/0013-gadget").children!) {
      expect(leaf.hasChildren).to.equal(undefined);
      expect(leaf.children).to.equal(undefined);
    }
  });
});

describe("buildTree: Orca limits on label and key", () => {
  it("falls back to the branch, then to a placeholder, for a worktree without a name", () => {
    const { items } = buildTree(
      snapshot([
        group({ workspaceId: "w1", name: "", branch: "dev" }),
        group({ workspaceId: "w2", name: "  ", branch: "" }),
        group({ workspaceId: "w3", name: "", branch: "", current: true }),
      ]),
    );
    expect(items.map((g) => g.label)).to.deep.equal(["dev", "(unnamed worktree)", "● (unnamed worktree)"]);
  });

  it("uses the specDirName for a spec with an empty title, and a placeholder if even that is empty", () => {
    const { items } = buildTree(
      snapshot([
        group({
          specs: [
            row({ specDirName: "0007-no-title", specId: "0007", title: "" }),
            row({ specDirName: "0008-blank", specId: "0008", title: "   " }),
            row({ specDirName: "", specId: "", title: "" }),
          ],
        }),
      ]),
    );
    expect(items[0].children!.map((s) => s.label)).to.deep.equal(["0007-no-title", "0008-blank", "(unnamed spec)"]);
  });

  it("never emits an empty or over-long label or key, and keys stay unique", () => {
    const long = "L".repeat(5000);
    const { items } = buildTree(
      snapshot([
        group({ workspaceId: "", name: long, branch: long, specs: [row({ specDirName: "", title: long })] }),
        group({ workspaceId: long + "a", specs: [row({ specDirName: long + "x" }), row({ specDirName: long + "y" })] }),
        group({ workspaceId: long + "b", specs: [row({ specDirName: long + "x" })] }),
      ]),
    );
    const all = flatten(items);
    for (const n of all) {
      expect(n.label.length, n.key).to.be.within(1, 1024);
      expect(n.key.length).to.be.within(1, 1024);
    }
    const keys = all.map((n) => n.key);
    expect(new Set(keys).size).to.equal(keys.length);
  });

  it("keeps a shortened key stable between calls", () => {
    const snap = snapshot([group({ workspaceId: "L".repeat(2000) })]);
    expect(buildTree(snap).items[0].key).to.equal(buildTree(snap).items[0].key);
  });

  it("gives an empty id a non-empty key that cannot clash with a literal one", () => {
    const { items } = buildTree(snapshot([group({ workspaceId: "" }), group({ workspaceId: "%00" })]));
    expect(items[0].key).to.not.equal("");
    expect(items[0].key).to.not.equal(items[1].key);
  });
});


describe("buildTree: item ceiling", () => {
  function big(groups: number, specsPerGroup: number): SpecsListResponse {
    return snapshot(
      Array.from({ length: groups }, (_, g) =>
        group({
          workspaceId: `ws-${g}`,
          name: `wt-${g}`,
          specs: Array.from({ length: specsPerGroup }, (_, i) =>
            row({ specDirName: `${String(i).padStart(4, "0")}-s`, specId: String(i).padStart(4, "0") }),
          ),
        }),
      ),
    );
  }
  function depth(nodes: readonly TreeNode[]): number {
    return nodes.length === 0 ? 0 : 1 + Math.max(...nodes.map((n) => depth(n.children ?? [])));
  }

  it("exports a ceiling under Orca's 2000 items", () => {
    expect(MAX_TREE_ITEMS).to.be.at.most(2000);
  });

  it("clips 3 groups x 360 specs all expanded (4300 items): every group keeps specs and a disabled note", () => {
    const snap = big(3, 360);
    const { items, clipped, hiddenSpecs } = buildTree(snap, new Set(flatKeys(snap)));
    // `big` rows carry plan and tasks, so an expanded spec costs 4 items.
    expect(clipped).to.equal(true);
    const all = flatten(items);
    expect(all.length).to.be.at.most(MAX_TREE_ITEMS);
    expect(depth(items)).to.be.at.most(16);
    let shown = 0;
    for (const g of items) {
      const kids = g.children!;
      const note = kids[kids.length - 1];
      expect(note.disabled).to.equal(true);
      expect(note.hasChildren).to.equal(undefined);
      expect(note.key).to.equal(`${g.key}/%more`);
      const specs = kids.slice(0, -1);
      expect(specs.length).to.be.greaterThan(0);
      expect(specs.length).to.be.lessThan(360);
      // The tail is what is cut: the head of the list stays in order.
      expect(specs.map((s) => s.label)[0]).to.equal("0000 — Widget");
      expect(note.label).to.equal(`… ${360 - specs.length} more specs not shown`);
      shown += specs.length;
    }
    expect(hiddenSpecs).to.equal(3 * 360 - shown);
    expect(all.length).to.be.greaterThan(MAX_TREE_ITEMS - 10); // the budget is used, not wasted
    const keys = all.map((n) => n.key);
    expect(new Set(keys).size).to.equal(keys.length);
  });

  it("clips collapsed specs too: 3 groups x 800 specs", () => {
    const { items, clipped } = buildTree(big(3, 800));
    expect(clipped).to.equal(true);
    expect(flatten(items).length).to.be.at.most(MAX_TREE_ITEMS);
    for (const g of items) expect(g.children![g.children!.length - 1].disabled).to.equal(true);
  });

  it("splits the budget fairly between groups", () => {
    const counts = buildTree(big(3, 800)).items.map((g) => g.children!.length - 1);
    expect(Math.max(...counts) - Math.min(...counts)).to.be.at.most(1);
  });

  it("gives a small group all its specs and leaves the rest to the big ones", () => {
    const snap = snapshot([...big(2, 2000).groups, group({ workspaceId: "tiny", specs: [row(), row({ specDirName: "0003-b" })] })]);
    const { items } = buildTree(snap);
    const tiny = items[2].children!;
    expect(tiny).to.have.length(2);
    expect(tiny.every((n) => !n.disabled)).to.equal(true);
    expect(flatten(items).length).to.be.at.most(MAX_TREE_ITEMS);
  });

  it("keeps the ceiling with every spec expanded, collapsing the ones that no longer fit", () => {
    const snap = big(3, 360);
    const { items, clipped } = buildTree(snap, new Set(flatKeys(snap)));
    expect(clipped).to.equal(true);
    expect(flatten(items).length).to.be.at.most(MAX_TREE_ITEMS);
    expect(depth(items)).to.be.at.most(16);
    for (const g of items) expect(g.children!.length).to.be.greaterThan(1);
    // A spec that no longer fits with its artifacts is shown collapsed, not dropped: only at the tail.
    for (const g of items) {
      const specs = g.children!.slice(0, -1);
      const collapsed = specs.filter((n) => n.hasChildren === true);
      expect(collapsed.length).to.be.at.most(3);
      expect(specs.slice(0, specs.length - collapsed.length).every((n) => n.children !== undefined)).to.equal(true);
    }
    const keys = flatten(items).map((n) => n.key);
    expect(new Set(keys).size).to.equal(keys.length);
  });

  it("does not clip when everything fits, even right at the ceiling", () => {
    const fits = buildTree(big(3, 100));
    expect(fits.clipped).to.equal(false);
    expect(fits.hiddenSpecs).to.equal(0);
    expect(flatten(fits.items).some((n) => n.disabled)).to.equal(false);
    // 1 group + 1899 specs = exactly 1900 items.
    const edge = buildTree(big(1, MAX_TREE_ITEMS - 1));
    expect(edge.clipped).to.equal(false);
    expect(flatten(edge.items)).to.have.length(MAX_TREE_ITEMS);
    expect(buildTree(big(1, MAX_TREE_ITEMS)).clipped).to.equal(true);
  });

  it("still honours the ceiling with hundreds of groups (little budget left for specs)", () => {
    const { items } = buildTree(big(900, 3));
    expect(flatten(items).length).to.be.at.most(MAX_TREE_ITEMS);
  });
});

function flatKeys(snap: SpecsListResponse): string[] {
  return [...buildActions(snap)].filter(([, t]) => t.kind === "spec").map(([k]) => k);
}

describe("buildActions", () => {
  it("maps every spec and artifact key to its target (raw ids, not escaped)", () => {
    const actions = buildActions(twoWorktrees());
    expect(actions.get("ws-main/0013-gadget")).to.deep.equal({
      kind: "spec",
      workspaceId: "ws-main",
      specDirName: "0013-gadget",
    });
    expect(actions.get("ws-wt/0013-gadget/plan")).to.deep.equal({
      kind: "artifact",
      workspaceId: "ws-wt",
      specDirName: "0013-gadget",
      artifact: "plan",
    });
    expect(actions.get("ws-main")).to.deep.equal({ kind: "group", workspaceId: "ws-main" });
    expect(actions.has("ws-main/0012-sprocket/plan")).to.equal(false);
  });

  it("covers every possible key: lazy children and clipped specs too", () => {
    const snap = twoWorktrees();
    // The tree starts collapsed, but the map still resolves every artifact of every spec.
    expect(buildActions(snap).has("ws-main/0013-gadget/tasks")).to.equal(true);
    const keys = new Set(buildActions(snap).keys());
    for (const n of flatten(buildTree(snap, new Set(flatKeys(snap))).items)) expect(keys.has(n.key)).to.equal(true);
    const big = snapshot([
      group({ specs: Array.from({ length: 2500 }, (_, i) => row({ specDirName: `${i}-s` })) }),
    ]);
    expect(buildActions(big).has("ws-main/2499-s/spec")).to.equal(true);
    expect(buildActions(big).size).to.equal(1 + 2500 * 4);
    expect([...buildActions(big).keys()].some((k) => k.endsWith("%more"))).to.equal(false);
  });

  it("returns raw ids for group and spec targets with odd characters", () => {
    const snap = snapshot([group({ workspaceId: "a/b", specs: [row({ specDirName: "0001-x/y%z" })] })]);
    const tree = buildTree(snap).items;
    const actions = buildActions(snap);
    expect(actions.get(tree[0].key)).to.deep.equal({ kind: "group", workspaceId: "a/b" });
    expect(actions.get(tree[0].children![0].key)).to.deep.equal({
      kind: "spec",
      workspaceId: "a/b",
      specDirName: "0001-x/y%z",
    });
  });

  it("has exactly one entry per tree node, and keeps raw ids for odd values", () => {
    const snap = snapshot([group({ workspaceId: "a/b", specs: [row({ specDirName: "0001-x" })] })]);
    const tree = openTree(snap);
    const actions = buildActions(snap);
    expect([...actions.keys()].sort()).to.deep.equal(flatten(tree).map((n) => n.key).sort());
    const target = actions.get(find(tree, "a%2Fb/0001-x/tasks").key);
    expect(target).to.deep.equal({ kind: "artifact", workspaceId: "a/b", specDirName: "0001-x", artifact: "tasks" });
  });
});

describe("buildTree: byte budget (Orca refuses a tree of ~512 KiB, not only 2000 items)", () => {
  /** `rows` collapsed rows of one group, each title `titleLen` characters long (the whole label is a bit longer). */
  function longTitles(rows: number, titleLen: number, groups = 1, fill = "x"): SpecsListResponse {
    return snapshot(
      Array.from({ length: groups }, (_, g) =>
        group({
          workspaceId: `ws-${g}`,
          name: `wt-${g}`,
          current: g === 0,
          specs: Array.from({ length: rows }, (_, i) => {
            const n = String(i).padStart(4, "0");
            return row({ specDirName: `${n}-thing`, specId: n, title: [...`${n} ${fill.repeat(titleLen)}`].slice(0, Math.max(titleLen, 5)).join("") });
          }),
        }),
      ),
    );
  }
  const jsonBytes = (value: unknown) => utf8(JSON.stringify(value));

  function expectWithinOrca(snap: SpecsListResponse, open: ReadonlySet<string> = new Set()) {
    const tree = buildTree(snap, open);
    const expanded = shownExpanded(INITIAL_UI, tree);
    expect(jsonBytes(tree.items) + jsonBytes(expanded), "own budget").to.be.at.most(MAX_TREE_BYTES);
    expect(parserBytes(tree.items, expanded), "Orca parser").to.be.below(ORCA_MAX_TREE_BYTES);
    expect(laneBytes({ items: tree.items, expanded }), "Orca render lane").to.be.below(ORCA_LANE_MAX_BYTES);
    expect(flatten(tree.items).length).to.be.at.most(MAX_TREE_ITEMS);
    return tree;
  }

  it("keeps the budget under Orca's 512 KiB, with room for the rest of the panel", () => {
    expect(MAX_TREE_BYTES).to.be.at.most(ORCA_MAX_TREE_BYTES - 64 * 1024);
    expect(MAX_TREE_BYTES).to.be.at.least(300 * 1024);
  });

  for (const titleLen of [20, 60, 120, 200]) {
    it(`1900 collapsed rows with ${titleLen}-character titles stay inside what Orca takes`, () => {
      const tree = expectWithinOrca(longTitles(MAX_TREE_ITEMS, titleLen));
      if (titleLen >= 60) {
        expect(tree.clipped).to.equal(true);
        expect(tree.hiddenSpecs).to.be.greaterThan(0);
      }
    });
  }

  it("a cut by bytes is the normal cut: hiddenSpecs, a disabled `more` note, the head of the list in order", () => {
    const snap = longTitles(1800, 200);
    const { items, clipped, hiddenSpecs } = expectWithinOrca(snap);
    const kids = items[0].children!;
    const note = kids[kids.length - 1];
    expect(clipped).to.equal(true);
    expect(note.disabled).to.equal(true);
    expect(note.key).to.equal(`${items[0].key}/%more`);
    const shown = kids.length - 1;
    expect(hiddenSpecs).to.equal(1800 - shown);
    expect(note.label).to.equal(`… ${1800 - shown} more specs not shown`);
    expect(kids[0].key).to.equal("ws-0/0000-thing");
    expect(kids[shown - 1].key).to.equal(`ws-0/${String(shown - 1).padStart(4, "0")}-thing`);
    // 200-character titles: far fewer rows than the item ceiling would allow.
    expect(shown).to.be.lessThan(1500);
  });

  it("spends the budget instead of wasting it: one more row would not fit", () => {
    const { items } = expectWithinOrca(longTitles(1800, 200));
    const used = jsonBytes(items) + jsonBytes([items[0].key]);
    expect(used).to.be.greaterThan(MAX_TREE_BYTES * 0.97);
  });

  it("does not cut anything that fits: short titles, 1899 rows, same as before", () => {
    const edge = buildTree(longTitles(MAX_TREE_ITEMS - 1, 10));
    expect(edge.clipped).to.equal(false);
    expect(flatten(edge.items)).to.have.length(MAX_TREE_ITEMS);
  });

  it("splits the byte cut fairly between groups", () => {
    const tree = expectWithinOrca(longTitles(800, 200, 3));
    const counts = tree.items.map((g) => g.children!.length - 1);
    expect(tree.clipped).to.equal(true);
    expect(Math.max(...counts) - Math.min(...counts)).to.be.at.most(1);
    for (const g of tree.items) expect(g.children![g.children!.length - 1].disabled).to.equal(true);
  });

  it("a small group keeps all its specs while the big ones are cut by bytes", () => {
    const snap = snapshot([...longTitles(1500, 200, 2).groups, group({ workspaceId: "tiny", specs: [row(), row({ specDirName: "0003-b" })] })]);
    const tree = expectWithinOrca(snap);
    expect(tree.items[2].children).to.have.length(2);
    expect(tree.items[0].children!.length).to.be.greaterThan(1);
  });

  it("open specs count too: the artifacts of long rows are cut by bytes, never half-open", () => {
    const snap = longTitles(900, 200);
    const everything = new Set(flatKeys(snap));
    const tree = expectWithinOrca(snap, everything);
    expect(tree.clipped).to.equal(true);
    const specs = tree.items[0].children!.slice(0, -1);
    // Every spec drawn open has its artifacts and is reported open; every collapsed one is lazy.
    for (const s of specs) {
      if (s.children) expect(tree.open.has(s.key)).to.equal(true);
      else {
        expect(s.hasChildren).to.equal(true);
        expect(tree.open.has(s.key)).to.equal(false);
      }
    }
    expect(specs.filter((s) => s.children).length).to.be.greaterThan(0);
    // Only the tail collapses.
    const firstCollapsed = specs.findIndex((s) => !s.children);
    if (firstCollapsed >= 0) expect(specs.slice(firstCollapsed).every((s) => !s.children || s.children.length > 0)).to.equal(true);
    expect(buildActions(snap).has(tree.items[0].children![0].key)).to.equal(true);
  });

  it("is deterministic and the keys stay unique after a byte cut", () => {
    const snap = longTitles(1800, 200, 2);
    expect(buildTree(snap)).to.deep.equal(buildTree(snap));
    const keys = flatten(buildTree(snap).items).map((n) => n.key);
    expect(new Set(keys).size).to.equal(keys.length);
  });

  it("measures non-ASCII text in bytes: CJK and emoji titles, 1900 rows", () => {
    for (const fill of ["字", "😀", "é"]) {
      const tree = expectWithinOrca(longTitles(MAX_TREE_ITEMS, 100, 1, fill));
      expect(tree.clipped, fill).to.equal(true);
      for (const n of flatten(tree.items)) expect(wellFormed(n.label), fill).to.equal(true);
    }
  });

  it("quotes and backslashes in titles (JSON escapes them) still fit", () => {
    const tree = expectWithinOrca(longTitles(MAX_TREE_ITEMS, 200, 1, '"\\'));
    expect(tree.clipped).to.equal(true);
  });
});

describe("buildTree: label and key units (UTF-16 code units, as Orca counts them)", () => {
  const emoji = "\u{1F600}";

  it("never cuts a label through a surrogate pair, whatever the offset of the cut", () => {
    for (let pad = 0; pad < 4; pad++) {
      const title = "x".repeat(pad) + emoji.repeat(400);
      const { items } = buildTree(snapshot([group({ name: title, branch: title, specs: [row({ title })] })]));
      for (const n of flatten(items)) {
        expect(wellFormed(n.label), `pad ${pad}: ${n.key}`).to.equal(true);
        expect(n.label.length).to.be.within(1, 1024);
      }
    }
  });

  it("never cuts a key through a surrogate pair, and the shortened key is stable and unique", () => {
    for (let pad = 0; pad < 4; pad++) {
      const name = "a".repeat(pad) + emoji.repeat(400);
      const snap = snapshot([
        group({ workspaceId: name + "1", specs: [row({ specDirName: name + "x" }), row({ specDirName: name + "y" })] }),
        group({ workspaceId: name + "2", specs: [row({ specDirName: name + "x" })] }),
      ]);
      const all = flatten(openTree(snap));
      for (const n of all) {
        expect(wellFormed(n.key), `pad ${pad}`).to.equal(true);
        expect(n.key.length).to.be.within(1, 1024);
        // What Orca hands back in onToggle/onAction is the key it was given: it must survive UTF-8.
        expect(Buffer.from(n.key, "utf8").toString("utf8")).to.equal(n.key);
      }
      expect(new Set(all.map((n) => n.key)).size).to.equal(all.length);
      expect(buildActions(snap).size).to.equal(all.length);
      for (const n of all) expect(buildActions(snap).has(n.key)).to.equal(true);
    }
  });

  it("counts units, not bytes: a 250-character CJK id keeps its whole key", () => {
    const id = "字".repeat(250);
    const { items } = buildTree(snapshot([group({ workspaceId: id, specs: [row({ specDirName: id })] })]));
    expect(items[0].key).to.equal(id);
    expect(items[0].children![0].key).to.equal(`${id}/${id}`);
    expect(items[0].children![0].key.length).to.be.at.most(1024);
  });

  it("an ASCII id past the cap is still cut to the cap and ends in a fingerprint", () => {
    const { items } = buildTree(snapshot([group({ workspaceId: "k".repeat(2000) })]));
    expect(items[0].key).to.match(/^k{291}~[0-9a-f]{8}$/);
  });
});
