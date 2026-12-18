import { expect } from "chai";
import {
  CLIPPED_NOTICE,
  MAX_TREE_BYTES,
  MAX_TREE_ITEMS,
  TASKS_CLIPPED_NOTICE,
  TRUNCATED_NOTICE,
  buildTree,
  viewState,
  type ViewState,
} from "../../src/panelModel";
import type { SpecRow, SpecsListResponse, WorktreeGroup } from "../../src/protocol";
import { ORCA_MAX_TREE_BYTES, parserBytes, utf8 } from "./orcaMeter";

// Synthetic data only. `viewState` is pure: no `orca` import, no I/O, input never mutated.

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
    current: true,
    remote: false,
    specs: [],
    ...overrides,
  };
}

function snapshot(groups: WorktreeGroup[], truncated = false): SpecsListResponse {
  return { epoch: "test-run", rev: 1, groups, truncated };
}

const withSpecs = (overrides: Partial<WorktreeGroup> = {}) => group({ specs: [row()], ...overrides });

const EMPTY = "No specs found under `specs/`";
const REMOTE = "Only local workspaces are read";

/** Everything but the tree itself: what the person reads. */
function texts(state: ViewState): string {
  const { kind, ...rest } = state as ViewState & { tree?: unknown; base?: unknown };
  const { tree: _tree, base, ...plain } = rest as { tree?: unknown; base?: ViewState };
  return JSON.stringify({ kind, plain, base: base ? texts(base) : undefined });
}

describe("viewState: empty", () => {
  it("no groups at all -> empty, with where specs are looked for", () => {
    const state = viewState(snapshot([]), undefined);
    expect(state).to.deep.equal({ kind: "empty", message: EMPTY });
  });

  it("groups without any spec -> empty (not tree)", () => {
    const state = viewState(snapshot([group(), group({ workspaceId: "ws-2", current: false })]), undefined);
    expect(state.kind).to.equal("empty");
  });

  it("one spec in any group is enough to leave empty", () => {
    const state = viewState(
      snapshot([group(), group({ workspaceId: "ws-2", current: false, specs: [row()] })]),
      undefined,
    );
    expect(state.kind).to.equal("tree");
  });
});

describe("viewState: remote", () => {
  it("focused worktree is remote -> remote notice, not an empty list", () => {
    const state = viewState(snapshot([group({ remote: true })]), undefined);
    expect(state).to.deep.equal({ kind: "remote", message: REMOTE });
  });

  it("a remote worktree that is not in focus does not trigger it", () => {
    const state = viewState(
      snapshot([group({ current: false, remote: true }), group({ workspaceId: "ws-2", specs: [row()] })]),
      undefined,
    );
    expect(state.kind).to.equal("tree");
  });

  it("decision: a remote focus hides the tree of the other (local) groups too", () => {
    const state = viewState(
      snapshot([group({ remote: true }), group({ workspaceId: "ws-2", current: false, specs: [row()] })]),
      undefined,
    );
    expect(state).to.deep.equal({ kind: "remote", message: REMOTE });
  });

  it("a focused local worktree without specs is empty, not remote", () => {
    expect(viewState(snapshot([group({ remote: false })]), undefined).kind).to.equal("empty");
  });

  it("remote wins over empty (the group has no specs because it is not read)", () => {
    const state = viewState(snapshot([group({ remote: true, specs: [] })]), undefined);
    expect(state.kind).to.equal("remote");
  });

  it("remote wins over truncated", () => {
    expect(viewState(snapshot([group({ remote: true })], true), undefined).kind).to.equal("remote");
  });
});

describe("viewState: truncated", () => {
  it("host cut the list -> truncated, with a warning and the tree that fits", () => {
    const snap = snapshot([withSpecs()], true);
    const state = viewState(snap, undefined);
    if (state.kind !== "truncated") throw new Error(`expected truncated, got ${state.kind}`);
    expect(state.notices).to.have.lengthOf(1);
    expect(state.notices[0]).to.match(/not shown/i);
    expect(state.tree.items).to.deep.equal(buildTree(snap).items);
  });

  it("a cut that left no rows is still truncated (it must not claim there are no specs)", () => {
    const state = viewState(snapshot([group()], true), undefined);
    expect(state.kind).to.equal("truncated");
  });

  it("only a literal true counts", () => {
    const snap = { ...snapshot([withSpecs()]), truncated: "true" } as unknown as SpecsListResponse;
    expect(viewState(snap, undefined).kind).to.equal("tree");
  });
});

describe("viewState: error", () => {
  const MESSAGES: Record<string, string> = {};

  for (const reason of ["missing", "host", "invalid"] as const) {
    it(`reason ${reason} -> error with its own fixed message`, () => {
      const state = viewState(snapshot([withSpecs()]), reason);
      if (state.kind !== "error") throw new Error(`expected error, got ${state.kind}`);
      expect(state.reason).to.equal(reason);
      expect(state.message).to.be.a("string").and.not.equal("");
      MESSAGES[reason] = state.message;
    });
  }

  it("each known reason has a distinct message", () => {
    const all = Object.values(MESSAGES);
    expect(all).to.have.lengthOf(3);
    expect(new Set(all).size).to.equal(3);
  });

  it("missing says the file is gone; host says Orca could not open it", () => {
    expect(MESSAGES.missing).to.match(/no longer exists/i);
    expect(MESSAGES.host).to.match(/could not open/i);
  });

  it("invalid says the spec is no longer in the list, and is not the missing or host text", () => {
    expect(MESSAGES.invalid).to.match(/no longer in the list/i);
    expect(MESSAGES.invalid).to.not.equal(MESSAGES.missing);
    expect(MESSAGES.invalid).to.not.equal(MESSAGES.host);
  });

  it("keeps the view underneath (base), so the list is not lost while the error shows", () => {
    const snap = snapshot([withSpecs()]);
    const state = viewState(snap, "missing");
    if (state.kind !== "error") throw new Error("expected error");
    expect(state.base).to.deep.equal(viewState(snap, undefined));
    expect(state.base?.kind).to.equal("tree");
  });

  it("error beats empty (and the base is empty)", () => {
    const state = viewState(snapshot([]), "missing");
    expect(state.kind).to.equal("error");
    expect((state as Extract<ViewState, { kind: "error" }>).base?.kind).to.equal("empty");
  });

  it("error beats remote and truncated", () => {
    const remote = viewState(snapshot([group({ remote: true })]), "host");
    expect(remote.kind).to.equal("error");
    expect((remote as Extract<ViewState, { kind: "error" }>).base?.kind).to.equal("remote");
    const cut = viewState(snapshot([withSpecs()], true), "host");
    expect(cut.kind).to.equal("error");
    expect((cut as Extract<ViewState, { kind: "error" }>).base?.kind).to.equal("truncated");
  });

  it("no error value (undefined, null, empty string, false) -> no error state", () => {
    for (const none of [undefined, null, "", false]) {
      expect(viewState(snapshot([withSpecs()]), none).kind, String(none)).to.equal("tree");
    }
  });

  it("a reason the model does not know still shows a generic error", () => {
    const state = viewState(snapshot([withSpecs()]), "something-new");
    if (state.kind !== "error") throw new Error("expected error");
    expect(state.reason).to.equal("unknown");
    expect(state.message).to.be.a("string").and.not.equal("");
    for (const known of Object.values(MESSAGES)) expect(state.message).to.not.equal(known);
  });

  it("names that live on Object.prototype are not reasons", () => {
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
      const state = viewState(snapshot([withSpecs()]), name);
      if (state.kind !== "error") throw new Error(`expected error for ${name}`);
      expect(state.reason, name).to.equal("unknown");
      expect(state.message, name).to.be.a("string");
    }
  });
});

describe("viewState: tree and clipped", () => {
  it("a normal snapshot -> tree, equal to buildTree, no notices", () => {
    const snap = snapshot([withSpecs()]);
    const state = viewState(snap, undefined);
    if (state.kind !== "tree") throw new Error(`expected tree, got ${state.kind}`);
    expect(state.tree).to.deep.equal(buildTree(snap));
    expect(state.notices).to.deep.equal([]);
  });

  it("passes the open keys down to buildTree", () => {
    const snap = snapshot([withSpecs()]);
    const key = "ws-main/0002-widget";
    const state = viewState(snap, undefined, new Set([key]));
    if (state.kind !== "tree") throw new Error("expected tree");
    expect(state.tree).to.deep.equal(buildTree(snap, new Set([key])));
    const spec = state.tree.items[0].children?.[0];
    expect(spec?.children?.map((c) => c.label)).to.include("spec.md");
  });

  const big = (truncated: boolean) =>
    snapshot(
      ["a", "b", "c"].map((id, gi) =>
        group({
          workspaceId: `ws-${id}`,
          current: gi === 0,
          specs: Array.from({ length: 360 }, (_, i) =>
            row({ specDirName: `${String(i).padStart(4, "0")}-s`, specId: String(i).padStart(4, "0") }),
          ),
        }),
      ),
      truncated,
    );

  const openAll = (snap: SpecsListResponse) =>
    new Set(snap.groups.flatMap((g) => g.specs.map((s) => `${g.workspaceId}/${s.specDirName}`)));

  it("3 x 360 specs, all open -> tree with a clipped warning (cut at MAX_TREE_ITEMS)", () => {
    const state = viewState(big(false), undefined, openAll(big(false)));
    if (state.kind !== "tree") throw new Error(`expected tree, got ${state.kind}`);
    expect(state.tree.clipped).to.equal(true);
    expect(state.tree.hiddenSpecs).to.be.greaterThan(0);
    expect(state.tree.hiddenTasks).to.equal(0); // no row carries `tasks`
    expect(state.notices).to.have.lengthOf(1);
    expect(state.notices[0]).to.match(/not shown/i);
    const count = (items: readonly { children?: readonly unknown[] }[]): number =>
      items.reduce((n, it) => n + 1 + count((it.children ?? []) as never), 0);
    expect(count(state.tree.items)).to.be.at.most(MAX_TREE_ITEMS);
  });

  it("1900 rows with 200-character titles (under the item cap, over the byte cap) -> tree with the clipped warning", () => {
    const wide = snapshot([
      group({
        specs: Array.from({ length: MAX_TREE_ITEMS }, (_, i) => {
          const n = String(i).padStart(4, "0");
          return row({ specDirName: `${n}-s`, specId: n, title: `${n} ${"x".repeat(195)}` });
        }),
      }),
    ]);
    const state = viewState(wide, undefined);
    if (state.kind !== "tree") throw new Error(`expected tree, got ${state.kind}`);
    expect(state.tree.clipped).to.equal(true);
    expect(state.tree.hiddenSpecs).to.be.greaterThan(0);
    expect(state.notices).to.deep.equal([CLIPPED_NOTICE]);
    const expanded = state.tree.items.map((g) => g.key);
    expect(utf8(JSON.stringify(state.tree.items)) + utf8(JSON.stringify(expanded))).to.be.at.most(MAX_TREE_BYTES);
    expect(parserBytes(state.tree.items, expanded)).to.be.below(ORCA_MAX_TREE_BYTES);
  });

  it("3 x 360 specs, none open, fit the panel: tree without a warning", () => {
    const state = viewState(big(false), undefined);
    if (state.kind !== "tree") throw new Error(`expected tree, got ${state.kind}`);
    expect(state.tree.clipped).to.equal(false);
    expect(state.notices).to.deep.equal([]);
  });

  it("a small tree has no clipped warning", () => {
    const state = viewState(snapshot([withSpecs()]), undefined);
    if (state.kind !== "tree") throw new Error("expected tree");
    expect(state.tree.clipped).to.equal(false);
    expect(state.notices).to.deep.equal([]);
  });

  it("host truncation plus clipping -> truncated, carrying both warnings, distinct", () => {
    const state = viewState(big(true), undefined, openAll(big(true)));
    if (state.kind !== "truncated") throw new Error(`expected truncated, got ${state.kind}`);
    expect(state.notices).to.deep.equal([TRUNCATED_NOTICE, CLIPPED_NOTICE]); // order is part of the contract
    expect(new Set(state.notices).size).to.equal(2);
  });

  it("hidden tasks add TASKS_CLIPPED_NOTICE last, for tree and for truncated; none hidden never does", () => {
    const tasks = Array.from({ length: 5 }, (_, i) => ({ id: `T00${i + 1}`, title: "t", status: "pending" as const }));
    const loaded = (truncated: boolean, tasksTotal: number) =>
      snapshot([withSpecs({ specs: [row({ tasksTotal, tasks })] })], truncated);
    const open = new Set(["ws-main/0002-widget"]);
    const hidden = viewState(loaded(false, 9), undefined, open);
    if (hidden.kind !== "tree") throw new Error("expected tree");
    expect(hidden.tree.hiddenTasks).to.equal(4);
    expect(hidden.notices).to.deep.equal([TASKS_CLIPPED_NOTICE]);
    const cut = viewState(loaded(true, 9), undefined, open);
    if (cut.kind !== "truncated") throw new Error("expected truncated");
    expect(cut.notices).to.deep.equal([TRUNCATED_NOTICE, TASKS_CLIPPED_NOTICE]);
    const one = viewState(loaded(false, 6), undefined, open); // a single hidden task is enough
    if (one.kind !== "tree") throw new Error("expected tree");
    expect(one.tree.hiddenTasks).to.equal(1);
    expect(one.notices).to.deep.equal([TASKS_CLIPPED_NOTICE]);
    const all = viewState(loaded(false, 5), undefined, open);
    if (all.kind !== "tree") throw new Error("expected tree");
    expect(all.tree.hiddenTasks).to.equal(0);
    expect(all.notices).to.deep.equal([]);
  });

  it("truncated without clipping carries only the host warning", () => {
    const state = viewState(snapshot([withSpecs()], true), undefined);
    if (state.kind !== "truncated") throw new Error("expected truncated");
    expect(state.notices).to.have.lengthOf(1);
  });
});

describe("viewState: malformed input never throws", () => {
  const bad: [string, unknown][] = [
    ["undefined", undefined],
    ["null", null],
    ["a string", "nope"],
    ["a number", 7],
    ["an empty object", {}],
    ["groups not an array", { rev: 1, groups: "x", truncated: false }],
    ["a null group", { rev: 1, groups: [null], truncated: false }],
    ["a group without specs", { rev: 1, groups: [{ workspaceId: "w", name: "n", branch: "b" }], truncated: false }],
    ["specs not an array", { rev: 1, groups: [{ ...group(), specs: 3 }], truncated: false }],
    ["a null spec row", { rev: 1, groups: [{ ...group(), specs: [null] }], truncated: false }],
    ["a row with no title", { rev: 1, groups: [{ ...group(), specs: [{ specDirName: "x" }] }], truncated: false }],
  ];

  for (const [name, input] of bad) {
    it(`${name} -> a state, no exception, no leaked message`, () => {
      const state = viewState(input as SpecsListResponse, undefined);
      expect(state.kind).to.be.oneOf(["empty", "error"]);
      expect(texts(state)).to.not.match(/TypeError|undefined|Cannot read|\.trim/);
      const withError = viewState(input as SpecsListResponse, "missing");
      expect(withError.kind).to.equal("error");
      expect((withError as Extract<ViewState, { kind: "error" }>).reason).to.equal("missing");
    });
  }

  it("unusable data with no open error is an error of its own, not a fake empty list", () => {
    const state = viewState({ rev: 1, groups: [null, { ...group(), specs: [null] }] } as never, undefined);
    expect(state.kind).to.equal("error");
    expect((state as Extract<ViewState, { kind: "error" }>).reason).to.equal("unavailable");
  });

  it("odd open errors do not throw", () => {
    const snap = snapshot([withSpecs()]);
    const hostile = {
      get reason(): string {
        throw new Error("/Users/x/secret");
      },
    };
    for (const odd of [42, true, {}, [], hostile, Symbol("s"), () => 1, 12345678901234567890n]) {
      expect(() => viewState(snap, odd as never), String(typeof odd)).to.not.throw();
      expect(viewState(snap, odd as never).kind).to.equal("error");
    }
  });
});

describe("viewState: privacy and purity", () => {
  const SECRET = "/Users/someone/private/specs/0001-x/spec.md";

  it("an open error never echoes the reason it was given (paths, exception messages)", () => {
    const snap = snapshot([withSpecs()]);
    for (const reason of [SECRET, `Error: ENOENT ${SECRET}`, "C:\\Users\\x\\spec.md"]) {
      const state = viewState(snap, reason);
      expect(JSON.stringify(state), reason).to.not.contain("Users");
      expect(JSON.stringify(state), reason).to.not.contain("ENOENT");
    }
  });

  it("texts outside the tree do not change with the data: no path, spec content or exception text", () => {
    const leak = (title: string, parseError?: string) =>
      snapshot([group({ name: title, specs: [row({ title, parseError, status: "unknown" })] })]);
    const cases: [string, () => ViewState][] = [
      ["clean empty", () => viewState(snapshot([group({ name: "demo", branch: "main" })]), undefined)],
      ["leaky empty", () => viewState(snapshot([group({ name: SECRET, branch: SECRET })]), undefined)],
      ["clean remote", () => viewState(snapshot([group({ remote: true, name: "demo" })]), undefined)],
      ["leaky remote", () => viewState(snapshot([group({ remote: true, name: SECRET })]), undefined)],
      ["clean missing", () => viewState(leak("Widget"), "missing")],
      ["leaky missing", () => viewState(leak(SECRET, `ENOENT ${SECRET}`), "missing")],
      ["clean host", () => viewState(leak("Widget"), "host")],
      ["leaky host", () => viewState(leak(SECRET, `ENOENT ${SECRET}`), "host")],
      ["clean unknown", () => viewState(leak("Widget"), "weird")],
      ["leaky unknown", () => viewState(leak(SECRET), `ENOENT ${SECRET}`)],
      ["clean truncated", () => viewState({ ...leak("Widget"), truncated: true }, undefined)],
      ["leaky truncated", () => viewState({ ...leak(SECRET, `ENOENT ${SECRET}`), truncated: true }, undefined)],
      ["clean broken", () => viewState({ groups: [null] } as never, undefined)],
      ["leaky broken", () => viewState({ groups: [{ ...group({ name: SECRET }), specs: [null] }] } as never, undefined)],
    ];
    const shown = new Map(cases.map(([name, make]) => [name, texts(make())]));
    for (const [name, text] of shown) {
      expect(text, name).to.not.contain("/Users");
      expect(text, name).to.not.contain("ENOENT");
      if (name.startsWith("leaky")) expect(text, name).to.equal(shown.get(name.replace("leaky", "clean")));
    }
  });

  it("does not mutate its input", () => {
    const freeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        Object.freeze(o);
        for (const v of Object.values(o)) freeze(v);
      }
      return o;
    };
    const snap = freeze(snapshot([withSpecs(), group({ workspaceId: "w2", current: false, remote: true })], true));
    const before = JSON.stringify(snap);
    const open = new Set(["ws-main/0002-widget"]);
    expect(() => viewState(snap, "missing", open)).to.not.throw();
    expect(JSON.stringify(snap)).to.equal(before);
    expect([...open]).to.deep.equal(["ws-main/0002-widget"]);
  });

  it("is deterministic", () => {
    const snap = snapshot([withSpecs()], true);
    expect(viewState(snap, "host")).to.deep.equal(viewState(snap, "host"));
  });
});
