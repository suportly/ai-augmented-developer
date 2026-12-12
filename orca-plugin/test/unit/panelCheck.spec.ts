import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { CLIPPED_NOTICE, EMPTY_MESSAGE, REMOTE_MESSAGE, TRUNCATED_NOTICE, UNAVAILABLE_MESSAGE } from "../../src/panelModel";

// What the real panel DRAWS in each scenario of src/panel.check.ts, read from `orca plugin check
// --json` (Orca's own renderer, offline). `orca plugin check` exits 0 for any panel that renders
// without throwing, so the exit code alone cannot tell a skeleton from the real screen: these
// assertions on the drawn tree do. Skips when the Orca CLI is not installed (like manifest.spec.ts).
const pluginRoot = path.resolve(__dirname, "..", "..");
const ORCA_CLI = "/Applications/Orca.app/Contents/Resources/bin/orca";

interface Node {
  type: string;
  props?: Record<string, unknown>;
  children?: (Node | string)[];
}
interface PanelResult {
  scenario?: string;
  summary: string[];
  tree?: Node;
  issues: unknown[];
  warnings: unknown[];
}
interface Item {
  key: string;
  label: string;
  description?: string;
  hasChildren?: boolean;
  children?: Item[];
}

function walk(node: Node | undefined, out: Node[] = []): Node[] {
  if (!node) return out;
  out.push(node);
  for (const child of node.children ?? []) if (typeof child !== "string") walk(child, out);
  return out;
}

function countItems(items: Item[]): number {
  return items.reduce((n, item) => n + 1 + countItems(item.children ?? []), 0);
}

describe("panel.check.ts scenarios, as Orca draws them", () => {
  let byScenario: Map<string, PanelResult>;
  let status: number | null;

  before(function () {
    this.timeout(120000);
    if (!fs.existsSync(ORCA_CLI)) this.skip();
    const r = spawnSync(ORCA_CLI, ["plugin", "check", pluginRoot, "--json"], {
      encoding: "utf8",
      timeout: 100000,
      // The report carries every scenario's whole tree (the two huge ones are ~0.5 MiB each); the 1 MiB default cuts it.
      maxBuffer: 64 * 1024 * 1024,
    });
    status = r.status;
    const parsed = JSON.parse(r.stdout) as { result: { panels: PanelResult[] } };
    byScenario = new Map(parsed.result.panels.map((p) => [p.scenario ?? "", p]));
  });

  const get = (name: string): PanelResult => {
    const result = byScenario.get(name);
    expect(result, `scenario ${name} was reported`).to.not.equal(undefined);
    return result as PanelResult;
  };
  const treeOf = (name: string): Item[] => {
    const tree = walk(get(name).tree).find((n) => n.type === "Tree");
    expect(tree, `scenario ${name} draws a Tree`).to.not.equal(undefined);
    return (tree as Node).props!.items as Item[];
  };
  const titles = (name: string, type: string): string[] =>
    walk(get(name).tree)
      .filter((n) => n.type === type)
      .map((n) => String(n.props?.title ?? ""));
  const texts = (name: string): string[] =>
    walk(get(name).tree)
      .filter((n) => n.type === "Callout")
      .flatMap((n) => (n.children ?? []).filter((c): c is string => typeof c === "string"));

  it("reports exactly the scenarios the file defines, all clean", () => {
    expect([...byScenario.keys()].sort()).to.deep.equal(
      ["empty", "huge", "huge long titles", "list", "list after an Orca event", "remote", "remote out of focus", "restarted worker", "truncated", "unavailable"],
    );
    for (const [name, result] of byScenario) {
      expect(result.issues, `${name}: issues`).to.deep.equal([]);
      expect(result.warnings, `${name}: warnings`).to.deep.equal([]);
    }
    expect(status).to.equal(0);
  });

  it("list: two worktrees, three specs, never the loading placeholder", () => {
    const items = treeOf("list");
    expect(items).to.have.length(2);
    expect(items.map((g) => g.label)).to.deep.equal(["demo · main", "● demo-feature · feature/0003-sprocket"]);
    expect(items.map((g) => (g.children ?? []).length)).to.deep.equal([2, 1]);
    expect(items[1].children![0].label).to.equal("● 0003 — Sprocket");
    expect(items[0].children![0].description).to.equal("implementing · 3/5 tasks · 2 open · approved");
    expect(items[0].children![1].description).to.equal("complete · 4/4 tasks · implemented");
    expect(items[1].children![0].description).to.equal("spec · draft");
    expect(get("list").summary.join("\n")).to.not.contain("Loading specs");
  });

  it("an Orca event after the first draw leaves the list as it was", () => {
    // `events` is delivered after the first draw; the panel does not listen to `theme`, and must not lose the list.
    expect(treeOf("list after an Orca event")).to.deep.equal(treeOf("list"));
    expect(get("list after an Orca event").summary).to.deep.equal(get("list").summary);
  });

  it("restarted worker: rev 0 under a new epoch is drawn like any first answer", () => {
    expect(treeOf("restarted worker")).to.deep.equal(treeOf("list"));
    expect(get("restarted worker").summary.join("\n")).to.not.contain("Loading specs");
  });

  it("empty and remote: a message in place of the list", () => {
    expect(titles("empty", "EmptyState")).to.deep.equal([EMPTY_MESSAGE]);
    expect(walk(get("empty").tree).some((n) => n.type === "Tree")).to.equal(false);
    expect(titles("remote", "EmptyState")).to.deep.equal([REMOTE_MESSAGE]);
    expect(walk(get("remote").tree).some((n) => n.type === "Tree")).to.equal(false);
  });

  it("a remote worktree out of focus is listed with its own note", () => {
    const items = treeOf("remote out of focus");
    expect(items).to.have.length(2);
    expect(items[1].description).to.equal("remote workspace, not read");
    expect(items[0].description).to.equal(undefined);
  });

  it("truncated: the notice above the list", () => {
    expect(texts("truncated")).to.include(TRUNCATED_NOTICE);
    expect(treeOf("truncated")).to.have.length(2);
  });

  it("huge: stays under the Tree cap and says the list was cut", () => {
    const items = treeOf("huge");
    expect(countItems(items)).to.be.at.most(2000);
    expect(texts("huge")).to.include(CLIPPED_NOTICE);
  });

  it("huge long titles: under the item cap's reach but over Orca's byte cap, it is cut by size and drawn", () => {
    // 3 x 800 specs with 200-character titles are ~1 MiB of data; the real parser refuses a tree over 512 KiB.
    const items = treeOf("huge long titles");
    expect(countItems(items)).to.be.at.most(2000);
    expect(countItems(items)).to.be.greaterThan(500);
    expect(Buffer.byteLength(JSON.stringify(items), "utf8")).to.be.below(512 * 1024);
    expect(texts("huge long titles")).to.include(CLIPPED_NOTICE);
    for (const g of items) {
      const kids = g.children ?? [];
      expect(kids.length).to.be.greaterThan(1);
      expect(kids[kids.length - 1].label).to.match(/^… \d+ more specs not shown$/);
    }
    expect(get("huge long titles").summary.join("\n")).to.not.contain("Loading specs");
  });

  it("unavailable: the load failure is a message with a way to retry, not a spinner", () => {
    expect(titles("unavailable", "EmptyState")).to.deep.equal([UNAVAILABLE_MESSAGE]);
    const buttons = walk(get("unavailable").tree).filter((n) => n.type === "Button");
    expect(buttons).to.have.length(1);
  });
});
