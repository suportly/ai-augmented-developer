import { expect } from "chai";
import {
  CLIPPED_NOTICE,
  EMPTY_MESSAGE,
  INITIAL_UI,
  MAX_TREE_ITEMS,
  REMOTE_GROUP_NOTE,
  REMOTE_MESSAGE,
  REMOTE_OTHERS_NOTICE,
  TRUNCATED_NOTICE,
  buildActions,
  buildTree,
  openSpecsOf,
  pressNode,
  sameSpecKeys,
  screenOf,
  settle,
  shownExpanded,
  toggleNode,
  viewState,
  type PanelUi,
  type TreeNode,
} from "../../src/panelModel";
import type { SpecRow, SpecsListResponse, WorktreeGroup } from "../../src/protocol";

// T027: what the panel needs from the model besides the tree itself (the effective open set, unique
// keys, the remote note, the press/toggle reducers and the screen description). Synthetic data only.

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
  return { workspaceId: "ws-main", name: "demo", branch: "main", current: false, remote: false, specs: [], ...overrides };
}

function snapshot(groups: WorktreeGroup[]): SpecsListResponse {
  return { epoch: "test-run", rev: 1, groups, truncated: false };
}

function numbered(count: number, from = 1): SpecRow[] {
  return Array.from({ length: count }, (_, i) => {
    const n = String(from + i).padStart(4, "0");
    return row({ specDirName: `${n}-thing`, specId: n, title: `Thing ${n}` });
  });
}

/** Every node of the tree, depth first. */
function flat(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);
}

const SPECS_OF = (items: readonly TreeNode[]) => items.flatMap((g) => g.children ?? []).filter((n) => !n.key.endsWith("/%more"));

describe("buildTree: the open set (note 4)", () => {
  const huge = snapshot([
    group({ workspaceId: "ws-a", specs: numbered(360) }),
    group({ workspaceId: "ws-b", specs: numbered(360) }),
    group({ workspaceId: "ws-c", specs: numbered(360) }),
  ]);

  it("an open spec that fits is in `open`; a closed one is not", () => {
    const snap = snapshot([group({ specs: numbered(3) })]);
    const result = buildTree(snap, new Set(["ws-main/0002-thing"]));
    expect([...result.open]).to.deep.equal(["ws-main/0002-thing"]);
  });

  it("nothing opened -> nothing open", () => {
    expect(buildTree(snapshot([group({ specs: numbered(3) })])).open.size).to.equal(0);
  });

  it("an open spec that does NOT fit leaves `open` and comes back collapsed and lazy", () => {
    // 3 x 360 specs, every spec asked open: each costs 4, the cap is far below, so most cannot open.
    const everything = new Set(
      huge.groups.flatMap((g) => g.specs.map((s) => `${g.workspaceId}/${s.specDirName}`)),
    );
    const result = buildTree(huge, everything);
    const specs = SPECS_OF(result.items);
    const opened = specs.filter((s) => s.children !== undefined);
    const closed = specs.filter((s) => s.children === undefined);
    expect(opened.length, "some specs open").to.be.greaterThan(0);
    expect(closed.length, "some asked-for specs did not fit").to.be.greaterThan(0);
    for (const spec of closed) expect(spec.hasChildren, spec.key).to.equal(true);
    expect([...result.open].sort()).to.deep.equal(opened.map((s) => s.key).sort());
    expect(flat(result.items).length).to.be.at.most(MAX_TREE_ITEMS);
  });

  it("never leaves a key that the Tree would show as loading: expanded node <=> has children", () => {
    const everything = new Set(
      huge.groups.flatMap((g) => g.specs.map((s) => `${g.workspaceId}/${s.specDirName}`)),
    );
    for (const asked of [new Set<string>(), new Set(["ws-a/0001-thing"]), everything]) {
      const result = buildTree(huge, asked);
      const ui: PanelUi = { specs: [...asked], collapsed: [] };
      const shown = new Set(shownExpanded(ui, result));
      for (const node of flat(result.items)) {
        if (shown.has(node.key)) {
          expect(node.children, `${node.key} is shown open, so it must carry its children`).to.not.equal(undefined);
        }
      }
    }
  });

  it("the cut spec is not in `open` even though the person asked for it (and the notice says so)", () => {
    const giant = snapshot(["ws-a", "ws-b", "ws-c"].map((id) => group({ workspaceId: id, specs: numbered(700) })));
    const state = viewState(giant, undefined, new Set(["ws-c/0700-thing"]));
    expect(state.kind).to.equal("tree");
    if (state.kind !== "tree") return;
    expect(state.notices).to.deep.equal([CLIPPED_NOTICE]);
    expect(state.tree.open.has("ws-c/0700-thing")).to.equal(false);
    expect(flat(state.tree.items).some((n) => n.key === "ws-c/0700-thing")).to.equal(false);
  });
});

describe("buildTree: the cut (note 6)", () => {
  it("says `1 more spec` in the singular and `N more specs` in the plural", () => {
    // 950 + 949 specs: 1901 items with the two group rows, over the cap. Each group gets 948 slots.
    const result = buildTree(
      snapshot([
        group({ workspaceId: "ws-a", specs: numbered(950) }),
        group({ workspaceId: "ws-b", specs: numbered(949) }),
      ]),
    );
    expect(result.hiddenSpecs).to.equal(3);
    expect(result.hiddenTasks).to.equal(0); // no row carries `tasks`
    expect(result.items[0].children!.at(-1)!.label).to.equal("… 2 more specs not shown");
    expect(result.items[1].children!.at(-1)!.label).to.equal("… 1 more spec not shown");
  });

  it("gives what a small group does not use to the big ones", () => {
    const snap = snapshot([
      group({ workspaceId: "ws-small", specs: numbered(10) }),
      group({ workspaceId: "ws-big", specs: numbered(3000) }),
    ]);
    const result = buildTree(snap);
    const [small, big] = result.items;
    expect(small.children).to.have.length(10); // never cut
    // The budget keeps a group row and a note slot per group (4); the small group takes 10 of the rest.
    expect(big.children!.length - 1).to.equal(MAX_TREE_ITEMS - 4 - 10);
    expect(flat(result.items).length).to.be.at.most(MAX_TREE_ITEMS);
  });
});

describe("buildTree: unique keys (note 5)", () => {
  // Two different 320-character ids with the same 32-bit FNV-1a fingerprint (found by search): once
  // shortened to 300 characters they used to come out as the very same key.
  const COLLIDING = ["x".repeat(320) + "7yzx", "x".repeat(320) + "e6ad"];

  function keysOf(snap: SpecsListResponse): string[] {
    return flat(buildTree(snap, new Set(buildActions(snap).keys())).items).map((n) => n.key);
  }

  it("two groups whose ids shorten to the same key stay distinct, each with its own target", () => {
    const snap = snapshot([
      group({ workspaceId: COLLIDING[0], specs: [row()] }),
      group({ workspaceId: COLLIDING[1], specs: [row()] }),
    ]);
    const keys = keysOf(snap);
    expect(new Set(keys).size, "no repeated key").to.equal(keys.length);
    const targets = buildActions(snap);
    const [a, b] = buildTree(snap).items;
    expect(a.key).to.not.equal(b.key);
    expect(targets.get(a.key)).to.deep.equal({ kind: "group", workspaceId: COLLIDING[0] });
    expect(targets.get(b.key)).to.deep.equal({ kind: "group", workspaceId: COLLIDING[1] });
  });

  it("two specs of a group whose names collide stay distinct, and so do their artifacts", () => {
    const snap = snapshot([
      group({
        specs: [row({ specDirName: COLLIDING[0] }), row({ specDirName: COLLIDING[1] })],
      }),
    ]);
    const keys = keysOf(snap);
    expect(new Set(keys).size).to.equal(keys.length);
    const targets = buildActions(snap);
    const specs = SPECS_OF(buildTree(snap).items);
    expect(targets.get(specs[0].key)).to.deep.equal({ kind: "spec", workspaceId: "ws-main", specDirName: COLLIDING[0] });
    expect(targets.get(specs[1].key)).to.deep.equal({ kind: "spec", workspaceId: "ws-main", specDirName: COLLIDING[1] });
    expect(targets.get(`${specs[1].key}/plan`)).to.deep.equal({
      kind: "artifact",
      workspaceId: "ws-main",
      specDirName: COLLIDING[1],
      artifact: "plan",
    });
  });

  it("the same workspace id twice (a worker bug) does not make the Orca Tree refuse the render", () => {
    const snap = snapshot([group({ specs: [row()] }), group({ specs: [row()] })]);
    const keys = keysOf(snap);
    expect(new Set(keys).size).to.equal(keys.length);
  });

  it("a cut tree and the full action map agree on every key they share (suffixes do not shift)", () => {
    // The first colliding group is cut away entirely only if it is the tail; keys must not depend on it.
    const snap = snapshot([
      group({ workspaceId: COLLIDING[0], specs: numbered(2000) }),
      group({ workspaceId: COLLIDING[1], specs: numbered(5) }),
    ]);
    const targets = buildActions(snap);
    const tree = buildTree(snap);
    for (const node of flat(tree.items)) {
      if (node.key.endsWith("/%more")) continue;
      expect(targets.has(node.key), node.key).to.equal(true);
    }
    const second = tree.items[1];
    expect(targets.get(second.key)).to.deep.equal({ kind: "group", workspaceId: COLLIDING[1] });
  });

  it("plain ids keep their plain keys (the pass changes nothing when nothing repeats)", () => {
    const snap = snapshot([group({ specs: [row()] })]);
    expect(keysOf(snap)).to.deep.equal(["ws-main", "ws-main/0002-widget", "ws-main/0002-widget/spec", "ws-main/0002-widget/plan", "ws-main/0002-widget/tasks"]);
  });
});

describe("a remote worktree out of focus (note 7)", () => {
  const snap = snapshot([
    group({ workspaceId: "ws-local", current: true, specs: [row()] }),
    group({ workspaceId: "ws-remote", name: "far", branch: "main", remote: true }),
  ]);

  it("its group says it was not read, in place of a silent empty group", () => {
    const { items } = buildTree(snap);
    expect(items[1].description).to.equal(REMOTE_GROUP_NOTE);
    expect(items[1].children).to.equal(undefined);
    expect("description" in items[0]).to.equal(false);
  });

  it("the note is the one fixed text, never the name or the branch", () => {
    expect(REMOTE_GROUP_NOTE).to.equal("remote workspace, not read");
  });

  it("when no group has specs the empty state still tells the remote one was not read", () => {
    const only = snapshot([group({ workspaceId: "ws-local", current: true }), group({ workspaceId: "ws-remote", remote: true })]);
    const state = viewState(only, undefined);
    expect(state).to.deep.equal({ kind: "empty", message: EMPTY_MESSAGE, notices: [REMOTE_OTHERS_NOTICE] });
  });

  it("an empty list with no remote group has no notices at all", () => {
    expect(viewState(snapshot([group({ current: true })]), undefined)).to.deep.equal({ kind: "empty", message: EMPTY_MESSAGE });
  });
});

describe("toggleNode", () => {
  const snap = snapshot([group({ specs: numbered(2) })]);
  const targets = buildActions(snap);

  it("opening a spec adds its key; closing removes it; opening twice keeps one", () => {
    let ui = toggleNode(INITIAL_UI, targets, { key: "ws-main/0001-thing", expanded: true });
    ui = toggleNode(ui, targets, { key: "ws-main/0001-thing", expanded: true });
    expect(ui.specs).to.deep.equal(["ws-main/0001-thing"]);
    ui = toggleNode(ui, targets, { key: "ws-main/0001-thing", expanded: false });
    expect(ui.specs).to.deep.equal([]);
  });

  it("a group is open unless the person folded it: folding records it, unfolding forgets it", () => {
    let ui = toggleNode(INITIAL_UI, targets, { key: "ws-main", expanded: false });
    expect(ui.collapsed).to.deep.equal(["ws-main"]);
    ui = toggleNode(ui, targets, { key: "ws-main", expanded: true });
    expect(ui.collapsed).to.deep.equal([]);
  });

  it("opening or closing a spec keeps the folded groups; folding a group keeps the open specs", () => {
    const ui: PanelUi = { specs: ["ws-main/0001-thing"], collapsed: ["ws-other"] };
    const opened = toggleNode(ui, targets, { key: "ws-main/0002-thing", expanded: true });
    expect(opened.specs).to.deep.equal(["ws-main/0001-thing", "ws-main/0002-thing"]);
    expect(opened.collapsed).to.deep.equal(["ws-other"]);
    const closed = toggleNode(opened, targets, { key: "ws-main/0001-thing", expanded: false });
    expect(closed.collapsed).to.deep.equal(["ws-other"]);
    const folded = toggleNode(ui, targets, { key: "ws-main", expanded: false });
    expect(folded.specs).to.deep.equal(["ws-main/0001-thing"]);
    expect(folded.collapsed).to.deep.equal(["ws-other", "ws-main"]);
  });

  it("pressing a spec keeps the folded groups too", () => {
    const ui: PanelUi = { specs: [], collapsed: ["ws-other"] };
    expect(pressNode(ui, targets, "ws-main/0001-thing").ui).to.deep.equal({
      specs: ["ws-main/0001-thing"],
      collapsed: ["ws-other"],
    });
  });

  it("an artifact leaf, an unknown key and a malformed payload change nothing", () => {
    const leaf = "ws-main/0001-thing/spec";
    for (const change of [
      { key: leaf, expanded: true },
      { key: "ws-gone", expanded: true },
      { key: 42, expanded: true },
      { key: "ws-main", expanded: "yes" },
      null,
      undefined,
      "ws-main",
    ]) {
      expect(toggleNode(INITIAL_UI, targets, change as never), JSON.stringify(change)).to.equal(INITIAL_UI);
    }
  });

  it("never mutates the state it was given", () => {
    const before: PanelUi = { specs: ["a"], collapsed: ["b"] };
    const frozen = JSON.parse(JSON.stringify(before)) as PanelUi;
    toggleNode(before, targets, { key: "ws-main", expanded: false });
    expect(before).to.deep.equal(frozen);
  });
});

describe("pressNode", () => {
  const snap = snapshot([group({ specs: numbered(2) })]);
  const targets = buildActions(snap);

  it("a spec opens (and stays open when pressed again)", () => {
    const first = pressNode(INITIAL_UI, targets, "ws-main/0002-thing");
    expect(first.ui.specs).to.deep.equal(["ws-main/0002-thing"]);
    expect(first.open).to.equal(undefined);
    const again = pressNode(first.ui, targets, "ws-main/0002-thing");
    expect(again.ui.specs).to.deep.equal(["ws-main/0002-thing"]);
  });

  it("an artifact leaf asks to open it, with the raw ids, and leaves the state alone", () => {
    const r = pressNode(INITIAL_UI, targets, "ws-main/0002-thing/plan");
    expect(r.open).to.deep.equal({ workspaceId: "ws-main", specDirName: "0002-thing", artifact: "plan" });
    expect(r.ui).to.equal(INITIAL_UI);
  });

  it("the request carries ids as they are, even with characters the key escapes", () => {
    const odd = snapshot([group({ workspaceId: "ws/a%b", specs: [row({ specDirName: "0001-a/b" })] })]);
    const t = buildActions(odd);
    const leaf = [...t.entries()].find(([, v]) => v.kind === "artifact" && v.artifact === "tasks")!;
    expect(pressNode(INITIAL_UI, t, leaf[0]).open).to.deep.equal({
      workspaceId: "ws/a%b",
      specDirName: "0001-a/b",
      artifact: "tasks",
    });
  });

  it("a group folds when open and unfolds when folded; nothing is requested", () => {
    const folded = pressNode(INITIAL_UI, targets, "ws-main");
    expect(folded.ui.collapsed).to.deep.equal(["ws-main"]);
    expect(folded.open).to.equal(undefined);
    expect(pressNode(folded.ui, targets, "ws-main").ui.collapsed).to.deep.equal([]);
  });

  it("an unknown or non-string key does nothing", () => {
    for (const key of ["ws-gone", "", 7, null, undefined, {}]) {
      const r = pressNode(INITIAL_UI, targets, key as never);
      expect(r.ui, String(key)).to.equal(INITIAL_UI);
      expect(r.open).to.equal(undefined);
    }
  });

  it("the more-note is not a target", () => {
    const big = snapshot([group({ specs: numbered(2000) })]);
    const r = pressNode(INITIAL_UI, buildActions(big), "ws-main/%more");
    expect(r.open).to.equal(undefined);
    expect(r.ui).to.equal(INITIAL_UI);
  });
});

describe("shownExpanded", () => {
  const snap = snapshot([
    group({ workspaceId: "ws-a", specs: numbered(2) }),
    group({ workspaceId: "ws-b", specs: numbered(2) }),
  ]);

  it("groups are open by default, specs only when opened", () => {
    expect(shownExpanded(INITIAL_UI, buildTree(snap))).to.deep.equal(["ws-a", "ws-b"]);
  });

  it("a folded group leaves the set; an open spec joins it", () => {
    const ui: PanelUi = { specs: ["ws-b/0001-thing"], collapsed: ["ws-a"] };
    expect(shownExpanded(ui, buildTree(snap, new Set(ui.specs)))).to.deep.equal(["ws-b", "ws-b/0001-thing"]);
  });

  it("a stale open key (a spec that is gone) is not passed to the Tree", () => {
    const ui: PanelUi = { specs: ["ws-a/0099-gone"], collapsed: [] };
    expect(shownExpanded(ui, buildTree(snap, new Set(ui.specs)))).to.deep.equal(["ws-a", "ws-b"]);
  });
});

describe("screenOf", () => {
  const spec = row();

  it("tree: the notices as warnings above the tree", () => {
    const big = snapshot([group({ specs: numbered(2000) })]);
    const screen = screenOf(viewState({ ...big, truncated: true }, undefined));
    expect(screen.alerts).to.deep.equal([
      { tone: "warning", text: TRUNCATED_NOTICE },
      { tone: "warning", text: CLIPPED_NOTICE },
    ]);
    expect(screen.tree).to.not.equal(undefined);
    expect(screen.message).to.equal(undefined);
  });

  it("a clean tree has no alerts", () => {
    const screen = screenOf(viewState(snapshot([group({ specs: [spec] })]), undefined));
    expect(screen.alerts).to.deep.equal([]);
    expect(screen.tree?.items).to.have.length(1);
  });

  it("empty and remote are a message and no tree", () => {
    expect(screenOf(viewState(snapshot([group()]), undefined))).to.deep.equal({ alerts: [], message: EMPTY_MESSAGE });
    const r = screenOf(viewState(snapshot([group({ current: true, remote: true })]), undefined));
    expect(r).to.deep.equal({ alerts: [], message: REMOTE_MESSAGE });
  });

  it("empty carries its remote notice as a warning", () => {
    const s = snapshot([group({ current: true }), group({ workspaceId: "r", remote: true })]);
    expect(screenOf(viewState(s, undefined))).to.deep.equal({
      alerts: [{ tone: "warning", text: REMOTE_OTHERS_NOTICE }],
      message: EMPTY_MESSAGE,
    });
  });

  it("an open error is a danger alert FIRST, over the view underneath, which stays", () => {
    const screen = screenOf(viewState(snapshot([group({ specs: [spec] })]), "missing"));
    expect(screen.alerts[0].tone).to.equal("danger");
    expect(screen.alerts[0].text).to.equal("That file no longer exists");
    expect(screen.tree?.items).to.have.length(1);
  });

  it("the open error comes before the notices of the view underneath", () => {
    const cut = { ...snapshot([group({ specs: [spec] })]), truncated: true };
    const screen = screenOf(viewState(cut, "host"));
    expect(screen.alerts).to.deep.equal([
      { tone: "danger", text: "Orca could not open the file" },
      { tone: "warning", text: TRUNCATED_NOTICE },
    ]);
  });

  it("an open error over an unusable snapshot is only the alert", () => {
    const screen = screenOf(viewState(null as never, "host"));
    expect(screen).to.deep.equal({ alerts: [{ tone: "danger", text: "Orca could not open the file" }] });
  });

  it("an unusable snapshot alone is the unavailable alert", () => {
    const screen = screenOf(viewState(null as never, undefined));
    expect(screen.alerts).to.have.length(1);
    expect(screen.alerts[0].tone).to.equal("danger");
    expect(screen.tree).to.equal(undefined);
  });
});

describe("settle", () => {
  // 1899 specs plus the group row fill the cap exactly; one spec opened (3 artifacts) tips it over.
  const full = snapshot([group({ specs: numbered(1899) })]);

  it("nothing opened -> the same object", () => {
    expect(settle(full, INITIAL_UI)).to.equal(INITIAL_UI);
  });

  it("an open spec that fits is kept (the same object)", () => {
    const ui: PanelUi = { specs: ["ws-main/0001-thing"], collapsed: [] };
    expect(settle(snapshot([group({ specs: numbered(3) })]), ui)).to.equal(ui);
  });

  it("a spec that is gone is dropped, and so is one the cap left collapsed; both count as a reset", () => {
    const ui: PanelUi = { specs: ["ws-main/0099-gone", "ws-main/1898-thing"], collapsed: ["ws-x"] };
    const settled = settle(full, ui);
    expect(settled.specs).to.deep.equal([]);
    expect(settled.collapsed).to.deep.equal(["ws-x"]); // folded groups are not touched
    expect(settled.resets).to.equal(1);
    expect(settle(full, settled)).to.equal(settled); // and then it is stable
  });

  it("the spec that did not fit is the one dropped; the ones that did stay", () => {
    const ui: PanelUi = { specs: ["ws-main/0001-thing", "ws-main/1898-thing"], collapsed: [] };
    const settled = settle(full, ui);
    expect(settled.specs).to.deep.equal(["ws-main/0001-thing"]);
  });

  it("resets accumulate", () => {
    const once = settle(full, { specs: ["ws-main/1898-thing"], collapsed: [] });
    const twice = settle(full, { ...once, specs: ["ws-main/1898-thing"] });
    expect(twice.resets).to.equal(2);
  });

  it("an unusable snapshot leaves the state alone", () => {
    const ui: PanelUi = { specs: ["a"], collapsed: [] };
    expect(settle(null as never, ui)).to.equal(ui);
  });

  it("a refused open changes what the Tree is given, so Orca drops its own open row", () => {
    const asked: PanelUi = { specs: ["ws-main/1898-thing"], collapsed: [] };
    const before = shownExpanded(INITIAL_UI, buildTree(full));
    const settled = settle(full, asked);
    const after = shownExpanded(settled, buildTree(full, new Set(settled.specs)));
    expect(after).to.not.deep.equal(before);
    expect(after).to.deep.equal(["ws-main", "%reset1"]);
  });

  it("without a reset the list is exactly the groups and the open specs", () => {
    expect(shownExpanded(INITIAL_UI, buildTree(full))).to.deep.equal(["ws-main"]);
  });
});

describe("openSpecsOf (0039 T011): what the panel asks the worker to read tasks for", () => {
  const two = snapshot([
    group({ workspaceId: "ws-a", specs: numbered(3) }),
    group({ workspaceId: "ws/b%", specs: [row({ specDirName: "0009-x/y", specId: "0009" })] }),
  ]);
  const targets = buildActions(two);
  const ui = (specs: string[]): PanelUi => ({ specs, collapsed: [] });

  it("nothing open -> an empty list", () => {
    expect(openSpecsOf(INITIAL_UI, targets)).to.deep.equal([]);
    expect(openSpecsOf(ui([]), new Map())).to.deep.equal([]);
  });

  it("maps each open spec key to its raw ids, in the order the person opened them", () => {
    const opened = ui(["ws-a/0003-thing", "ws-a/0001-thing", "ws%2Fb%25/0009-x%2Fy"]);
    expect(openSpecsOf(opened, targets)).to.deep.equal([
      { workspaceId: "ws-a", specDirName: "0003-thing" },
      { workspaceId: "ws-a", specDirName: "0001-thing" },
      { workspaceId: "ws/b%", specDirName: "0009-x/y" }, // ids, not the escaped key parts
    ]);
  });

  it("skips keys that are not in the targets (a spec that vanished from the snapshot)", () => {
    const opened = ui(["ws-a/0099-gone", "ws-a/0002-thing", "nope"]);
    expect(openSpecsOf(opened, targets)).to.deep.equal([{ workspaceId: "ws-a", specDirName: "0002-thing" }]);
  });

  it("ignores group, artifact and task keys: only specs are asked for", () => {
    const opened = ui(["ws-a", "ws-a/0001-thing/spec", "ws-a/0001-thing/t:T001", "ws-a/0001-thing"]);
    expect(openSpecsOf(opened, targets)).to.deep.equal([{ workspaceId: "ws-a", specDirName: "0001-thing" }]);
  });

  it("sends at most 100, the first ones opened (ADR-6)", () => {
    const many = snapshot([group({ workspaceId: "ws-a", specs: numbered(150) })]);
    const keys = many.groups[0].specs.map((r) => `ws-a/${r.specDirName}`);
    const sent = openSpecsOf(ui(keys), buildActions(many));
    expect(sent).to.have.length(100);
    expect(sent[0]).to.deep.equal({ workspaceId: "ws-a", specDirName: "0001-thing" });
    expect(sent[99]).to.deep.equal({ workspaceId: "ws-a", specDirName: "0100-thing" });
    expect(openSpecsOf(ui(keys.slice(0, 100)), buildActions(many))).to.have.length(100);
  });

  it("the cap counts specs that were sent, not keys that were skipped", () => {
    const many = snapshot([group({ workspaceId: "ws-a", specs: numbered(120) })]);
    const keys = ["ws-a/ghost-1", "ws-a/ghost-2", ...many.groups[0].specs.map((r) => `ws-a/${r.specDirName}`)];
    const sent = openSpecsOf(ui(keys), buildActions(many));
    expect(sent).to.have.length(100);
    expect(sent[0].specDirName).to.equal("0001-thing");
  });

  it("does not mutate its inputs and returns a fresh list each time", () => {
    const opened = ui(["ws-a/0001-thing"]);
    const a = openSpecsOf(opened, targets);
    const b = openSpecsOf(opened, targets);
    expect(a).to.deep.equal(b);
    expect(a).to.not.equal(b);
    expect(opened.specs).to.deep.equal(["ws-a/0001-thing"]);
  });
});

describe("sameSpecKeys (0039 T011 review): did the set of open specs change?", () => {
  const ui = (specs: string[], collapsed: string[] = []): PanelUi => ({ specs, collapsed });

  it("the same keys (even in another order) are the same set", () => {
    expect(sameSpecKeys(ui(["a/1", "a/2"]), ui(["a/1", "a/2"]))).to.equal(true);
    expect(sameSpecKeys(ui(["a/1", "a/2"]), ui(["a/2", "a/1"]))).to.equal(true);
    expect(sameSpecKeys(INITIAL_UI, ui([]))).to.equal(true);
  });

  it("one key more or one less is a change", () => {
    expect(sameSpecKeys(ui([]), ui(["a/1"]))).to.equal(false);
    expect(sameSpecKeys(ui(["a/1", "a/2"]), ui(["a/1"]))).to.equal(false);
  });

  it("one key out and another in, at the same length, is a change (a length check would miss it)", () => {
    expect(sameSpecKeys(ui(["a/9"]), ui(["a/1"]))).to.equal(false);
    expect(sameSpecKeys(ui(["a/1", "a/2"]), ui(["a/1", "a/3"]))).to.equal(false);
  });

  it("folding a group, or a reset count, is not a change of the open specs", () => {
    expect(sameSpecKeys(ui(["a/1"]), { specs: ["a/1"], collapsed: ["a"], resets: 2 })).to.equal(true);
  });
});
