import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";

// The README is part of the plugin's contract with the person installing it: it must say
// what access is requested and why, how to install, and what the plugin does not do.
// These assertions tie the prose to orca-plugin.json so the two cannot drift apart.
const pluginRoot = path.resolve(__dirname, "..", "..");
const REPO_URL = "https://github.com/suportly/ai-augmented-developer";

const manifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, "orca-plugin.json"), "utf8")) as {
  version: string;
  engines: { orca: string };
  capabilities: { kind: string }[];
};
const readme = fs.readFileSync(path.join(pluginRoot, "README.md"), "utf8");
const changelog = fs.readFileSync(path.join(pluginRoot, "CHANGELOG.md"), "utf8");
const flat = readme.replace(/\s+/g, " ");
const flatLog = changelog.replace(/\s+/g, " ");
const kinds = manifest.capabilities.map((c) => c.kind);

// The list item that starts with the capability in backticks, i.e. the line that explains it
// (not merely the first line that mentions it).
const explanationFor = (kind: string): string => {
  const line = readme.split("\n").find((l) => l.startsWith("- `" + kind + "`:"));
  return line ?? "";
};

// Anything shaped like a capability (`namespace:name`), with or without backticks.
const capabilityLike = (text: string): string[] =>
  [...text.matchAll(/\b[a-z][a-z-]*:[a-z][a-z-]*\b/g)].map((m) => m[0]);

describe("orca-plugin README", () => {
  it("cites every manifest capability by name and explains each in its own list item", () => {
    expect(kinds.length).to.be.greaterThan(0);
    for (const kind of kinds) {
      expect(explanationFor(kind), `no "- \`${kind}\`: ..." item`).to.not.equal("");
    }
    expect(explanationFor("workspace:read")).to.match(/list/i).and.to.match(/worktree/i).and.to.match(/context/i);
    expect(explanationFor("workspace:write")).to.match(/open/i).and.to.match(/editor/i).and.to.match(/worktree/i);
  });

  it("cites no capability outside the manifest, with or without backticks", () => {
    const cited = capabilityLike(readme);
    expect(cited.length).to.be.greaterThan(0);
    for (const kind of cited) {
      expect(kinds, `README cites ${kind}, which the manifest does not request`).to.include(kind);
    }
  });

  it("says full-access approval is required and that the capabilities are approved by the person", () => {
    expect(flat).to.match(/full-access approval/i);
    expect(flat).to.match(/approve/i);
  });

  it("names the version of the manifest, equal in package.json and with its own CHANGELOG section", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(pluginRoot, "package.json"), "utf8")) as { version: string };
    const lock = JSON.parse(fs.readFileSync(path.join(pluginRoot, "package-lock.json"), "utf8")) as {
      version: string;
      packages: Record<string, { version: string }>;
    };
    expect([pkg.version, lock.version, lock.packages[""].version]).to.deep.equal(Array(3).fill(manifest.version));
    expect(fs.readFileSync(path.join(pluginRoot, "CHANGELOG.md"), "utf8")).to.include(`\n## [${manifest.version}] - `);
    expect(flat).to.include(`manifest version is \`${manifest.version}\``);
    expect(flat).to.not.match(/first release/i);
    expect(flat).to.not.match(/no release yet/i);
    expect(flat).to.not.match(/once the first release is published/i);
    expect(flat).to.not.include("0.0.0");
    const install = readme.slice(readme.indexOf("## Install"), readme.indexOf("## Access")).replace(/\s+/g, " ");
    expect(install).to.not.match(/Unreleased/);
  });

  it("says the catalog on main pins the releases and that installing from the catalog was not exercised end to end", () => {
    // No version here: this README ships in the release commit, before the entry of that release exists.
    expect(flat).to.match(/the catalog on `main` lists the published releases/i);
    expect(flat).to.match(/installing from the catalog was not exercised end to end/i);
    expect(flat).to.not.match(/available once the catalog entry/i);
    expect(flat).to.not.match(/not yet exercised end to end/i);
    // No claim that the catalog install works.
    expect(flat).to.not.match(/catalog (install|route) (works|was verified|has been verified)/i);
  });

  it("names the catalog route with this repository's URL, flagged as not exercised end to end", () => {
    const line = readme.split("\n").find((l) => l.includes("Catalog sources")) ?? "";
    expect(line).to.include("Settings > Plugins > Add plugin > Catalog sources");
    expect(line).to.include(REPO_URL);
    expect(line).to.match(/was not exercised end to end/i);
    expect(line).to.match(/`main`/);
  });

  it("states the minimum Orca version from the manifest", () => {
    const floor = manifest.engines.orca.replace(/^[^0-9]*/, "");
    expect(floor).to.match(/^\d+\.\d+\.\d+$/);
    expect(flat).to.include(floor);
  });

  it("carries no credentials in any URL", () => {
    const urls = readme.match(/https?:\/\/[^\s)>\]`]+/g) ?? [];
    expect(urls.length).to.be.greaterThan(0);
    for (const url of urls) {
      expect(url, url).to.not.match(/^https?:\/\/[^/]*@/);
      expect(url, url).to.not.match(/token|password|secret/i);
    }
  });

  it("declares the limitations", () => {
    expect(flat).to.match(/local workspaces only|only local workspaces/i);
    expect(flat).to.match(/(does not|cannot|can't) jump to a line|no jump to a line/i);
    expect(flat).to.match(/read-only/i);
    expect(flat).to.match(/Windows[^.]*not tested/i);
    expect(flat).to.match(/`\*\*Status:\*\*`[^.]*`unknown`/);
  });

  it("says the clients agree on Status only after the extension is released with the fix, and that the panel cuts text", () => {
    expect(flat).to.match(/agree only once the extension is released/i);
    expect(flat).to.match(/258 px/);
    expect(flat).to.match(/title and the tail of the description are cut/i);
    expect(flat).to.not.match(/so both clients agree/i);
  });

  it("says plainly that a status the parser could not read reaches the panel but never the logs", () => {
    expect(flat).to.match(/does not log the content of your specs/i);
    expect(flat).to.match(/cut at 120 characters/i);
  });

  it("states the read bounds and what they do not cover", () => {
    expect(flat).to.match(/over 512 KiB is not read/i);
    expect(flat).to.match(/over 4096 characters is ignored by the parsers instead of being cut/i);
    expect(flat).to.match(/more than about 950 worktrees/i);
    expect(flat).to.match(/no cap/i);
    expect(flat).to.not.match(/5 MiB/);
  });

  it("describes the focus side effect as observed on a real Orca, with what the evidence does not show", () => {
    expect(flat).to.match(/not the focused (one|worktree)/i);
    expect(flat).to.match(/asks Orca to show that worktree/i);
    // Confirmed in T034 (evidence/commands.txt, open-nonfocused): say so, name the Orca version, and
    // do not claim more than was captured (the editor tab was not captured).
    expect(flat).to.match(/was observed on Orca 1\.4\.305/i);
    expect(flat).to.match(/the focus moved to that worktree/i);
    expect(flat).to.match(/editor tab itself/i);
    expect(flat).to.not.match(/to be confirmed/i);
    expect(flat).to.not.match(/expected to move/i);
  });

  it("quotes what Orca's approval prompt says about workspace:write and says what the plugin actually calls", () => {
    // The wording the person sees in `orca plugin validate` (evidence/commands.txt). The prompt is much
    // wider than the use of the capability, so the README must not describe it as narrower than it is.
    expect(flat).to.include(
      "Open and rename your workspaces, hide projects from the sidebar or show them again, focus their terminals, open their files in Orca, and run its built-in commands",
    );
    expect(explanationFor("workspace:write")).to.match(/open-workspace and open-file-in-editor/i);
    expect(explanationFor("workspace:write")).to.match(/does not rename or hide anything/i);
  });

  it("says the catalog install was not exercised and that each release entry is added by hand after the merge", () => {
    expect(flat).to.match(/installing from the catalog[\s\S]{0,80}was not exercised end to end/i);
    expect(flat).to.match(/is added by hand after the merge/i);
    expect(flat).to.include("docs/RELEASING.md");
    expect(flat).to.match(/orca plugin dev load orca-plugin/);
  });

  it("states that the plugin uses no network and never writes to the repository", () => {
    expect(flat).to.match(/no network/i);
    expect(flat).to.match(/never writes/i);
  });

  it("says updates follow saved files with a periodic rescan as fallback", () => {
    expect(flat).to.match(/when files are saved/i);
    expect(flat).to.match(/periodic rescan/i);
  });

  it("says the panel lists the tasks of an open spec, each with an icon and its status as text", () => {
    const section = flat.slice(flat.indexOf("## Task list"), flat.indexOf("## Install"));
    expect(section, "a '## Task list' section before Install").to.not.equal("");
    expect(section).to.match(/tasks of an open spec/i);
    expect(section).to.match(/icon/i);
    expect(section).to.match(/status as text|status in text/i);
    for (const status of ["pending", "in progress", "blocked", "done", "unknown"]) {
      expect(section, status).to.include(`\`${status}\``);
    }
    expect(section).to.match(/pressing a task opens the `tasks\.md` of its spec/i);
    expect(section).to.match(/does not jump to a line/i);
    expect(readme.split("\n").some((l) => l.startsWith("- ") && /task list/i.test(l)), "Task list in What it does").to.equal(true);
  });

  it("states the task limits and the notices that say tasks were cut", () => {
    expect(flat).to.match(/100 specs open at a time/i);
    expect(flat).to.match(/200 tasks per spec/i);
    expect(flat).to.include("… N more tasks not shown");
    expect(flat).to.include("Some tasks are not shown");
  });

  it("states the limits that the cut and the budgets leave: hidden active task, byte budget, remote, extra request", () => {
    const section = flat.slice(flat.indexOf("## Task list"), flat.indexOf("## Install"));
    // (a) the cut keeps the first tasks of the file, with no filter by status
    expect(section).to.match(/keeps the first tasks of `tasks\.md`/i);
    expect(section).to.match(/no filter by status/i);
    expect(section).to.match(/task that is `in progress` or `blocked`/i);
    // (b) the worker answers within a byte budget, so many open specs mean fewer tasks each
    expect(section).to.match(/byte budget per response/i);
    expect(section).to.match(/a spec with 40 tasks can show fewer when many specs are open/i);
    // (c) a remote worktree out of focus is not read
    expect(section).to.match(/remote worktree out of focus/i);
    expect(section).to.match(/remote workspace, not read/i);
    expect(section).to.match(/shows no tasks/i);
    // (d) one extra request, so the tasks come after the artifacts
    expect(section).to.match(/one extra request/i);
    expect(section).to.match(/a moment after the artifacts/i);
  });

  it("says the task list needs the updated plugin and degrades quietly otherwise", () => {
    expect(flat).to.match(/old panel or an old worker/i);
    expect(flat).to.match(/no tasks and no error/i);
  });

  it("keeps the panel read-only after the task list and promises no latency for it", () => {
    const section = flat.slice(flat.indexOf("## Task list"), flat.indexOf("## Install"));
    expect(section).to.match(/read-only/i);
    expect(section).to.not.match(/\b\d+\s?(s|ms)\b/i);
    expect(section).to.not.match(/instant/i);
  });

  it("makes no unmeasured latency promise and does not mention the Marketplace", () => {
    expect(flat).to.not.match(/\b\d+\s?ms\b/i);
    expect(flat).to.not.match(/real[- ]time/i);
    expect(flat).to.not.match(/marketplace/i);
  });
});

describe("orca-plugin CHANGELOG", () => {
  // Dated release headings, in file order.
  const headings = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/gm)];
  // The text of one release: from its heading to the next H2 (or the end of the file).
  const blockOf = (version: string): string => {
    const from = headings.find((h) => h[1] === version);
    expect(from, `dated heading for ${version}`).to.not.equal(undefined);
    const rest = changelog.slice((from?.index ?? 0) + (from?.[0].length ?? 0));
    const next = rest.search(/^## \[/m);
    return next === -1 ? rest : rest.slice(0, next);
  };

  it("keeps the heading order: Unreleased, then the manifest version, down to 0.1.0", () => {
    const unreleased = changelog.indexOf("## [Unreleased]");
    expect(unreleased, "[Unreleased] heading").to.be.greaterThan(-1);
    expect(headings[0]?.index ?? -1, "newest release below Unreleased").to.be.greaterThan(unreleased);
    expect(headings[0]?.[1], "the newest release is the manifest version").to.equal(manifest.version);
    expect(headings[headings.length - 1]?.[1]).to.equal("0.1.0");
  });

  it("records the task list under 0.2.0", () => {
    const block = blockOf("0.2.0");
    expect(block).to.match(/^### Added/m);
    const entry = block.split("\n").find((l) => l.startsWith("- ")) ?? "";
    expect(entry, "first list item under 0.2.0").to.match(/tasks/i);
  });

  it("keeps the entries under the release block and drops the pre-release wording", () => {
    const block = changelog.slice(changelog.indexOf(`## [${manifest.version}]`));
    expect(block).to.match(/^### Added/m);
    expect(block).to.include("**Specs** panel");
    expect(flatLog).to.not.match(/nothing released yet/i);
    expect(flatLog).to.not.match(/no release yet/i);
    expect(flatLog).to.not.include("0.0.0");
  });

  it("mentions the manifest version", () => {
    expect(changelog).to.include(manifest.version);
  });

  it("cites exactly the manifest capabilities, with or without backticks", () => {
    for (const kind of kinds) expect(changelog, kind).to.include(kind);
    for (const kind of capabilityLike(changelog)) {
      expect(kinds, `CHANGELOG cites ${kind}, which the manifest does not request`).to.include(kind);
    }
  });

  it("keeps the fallback rescan and the read-only claims", () => {
    expect(flatLog).to.match(/periodic rescan/i);
    expect(flatLog).to.match(/no network/i);
  });

  it("does not repeat the limitations, which live in the README", () => {
    expect(changelog).to.not.match(/^#+ .*limitations/im);
  });

  it("does not mention the Marketplace", () => {
    expect(changelog).to.not.match(/marketplace/i);
  });
});
