import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";

// T033 (spec 0037): the repository-level docs carry the Orca plugin. Art. VII needs a CREDITS entry
// for what was taken from stablyai/orca (scaffold and example) and from the official catalog's CI;
// the root CHANGELOG records the spec under [Unreleased]; the root README says the plugin exists
// next to the VS Code Spec Explorer without promising an install route that does not exist yet.
// Anchors are short terms, not whole sentences, so a rewording does not break the test but a
// removed fact does.
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const read = (name: string): string => fs.readFileSync(path.join(repoRoot, name), "utf8");

// Text of the section that starts at a heading line matching `start`, up to the next heading of
// the same or a higher level.
function section(body: string, start: RegExp, level: number): string {
  const lines = body.split("\n");
  const from = lines.findIndex((l) => start.test(l));
  expect(from, `heading ${start} not found`).to.be.greaterThan(-1);
  const stop = new RegExp(`^#{1,${level}} `);
  let to = lines.length;
  for (let i = from + 1; i < lines.length; i++) {
    if (stop.test(lines[i])) {
      to = i;
      break;
    }
  }
  return lines.slice(from, to).join("\n");
}

describe("repository docs for the Orca plugin (T033, Art. VII)", () => {
  describe("CREDITS.md", () => {
    // Lazy, so a missing entry fails each test with its own message instead of the whole file at load.
    const entry = (): string => section(read("CREDITS.md"), /^### .*\[stablyai\/orca\]/, 3);
    const flat = (): string => entry().replace(/\s+/g, " ");

    it("has an entry whose heading links the stablyai/orca repository", () => {
      expect(entry().split("\n")[0]).to.include("https://github.com/stablyai/orca");
    });

    it("names the scaffold and the example the manifest started from", () => {
      expect(flat()).to.include("orca plugin create");
      expect(flat()).to.include("examples/plugins/hello-worker-panel");
    });

    it("names the official catalog CI the workflow follows", () => {
      expect(flat()).to.include("stablyai/orca-plugins");
      expect(flat()).to.include("validate-catalog.yml");
    });

    it("states the MIT license and the real holder of stablyai/orca, with the date it was checked", () => {
      // One regex for the notice as the upstream LICENSE writes it, so MIT and the holder cannot
      // drift apart into unrelated places of the entry.
      expect(flat()).to.match(/MIT License, `Copyright \(c\) 2026 Lovecast Inc\.`/);
      expect(flat()).to.match(/checked [^.]*\b20\d\d-\d\d-\d\d\b/);
    });

    it("does not claim a license for stablyai/orca-plugins, which has none at its root", () => {
      const afterPlugins = flat().slice(flat().indexOf("stablyai/orca-plugins"));
      expect(afterPlugins).to.match(/no (top-level|root) licen[sc]e/i);
      expect(afterPlugins).to.not.match(/\bMIT\b/);
    });

    it("says we do not bundle Orca or its example", () => {
      expect(flat()).to.match(/do not bundle|not bundled/i);
    });

    it("says honestly what coincides with the original workflow, not that none of it was copied", () => {
      // The workflow shares its structure and the install/action commands with validate-catalog.yml.
      // These anchors fail if the entry goes back to claiming nothing was copied (Art. VII).
      const f = flat();
      expect(f).to.match(/coincide/i);
      expect(f).to.include("pnpm install --frozen-lockfile --ignore-scripts");
      expect(f).to.match(/step names and comments were rewritten/i);
      expect(f).to.match(/do not claim to have written/i);
      expect(f).to.not.match(/copied none|none of its text|nothing (was )?copied/i);
    });

    it("the workflow really has its own step names and comments, as the entry says", () => {
      const wf = read(".github/workflows/orca-plugin.yml");
      for (const original of ["name: Install Orca validator", "name: Check out Orca", "name: Check out this repository", "# Why no install scripts", "# Why full history"]) {
        expect(wf, original).to.not.include(original);
      }
    });

    it("quotes the orca-plugins README on per-plugin licensing, since the repository has no root license", () => {
      expect(flat()).to.include('its own manifest and licence');
    });
  });

  // RELEASE STEP (done for 0.1.0, the first release): the "no release yet" anchors became "0.1.0 is the
  // first version" (now only in the CHANGELOG; the README names the current version) plus "catalog
  // install not yet exercised". The framework CHANGELOG recorded spec 0037 under [Unreleased] until the
  // framework release 0.31.0 moved the entry to its own section, so the entry is found by content: the
  // one "## [...]" section that cites spec 0037, whatever its heading.
  describe("CHANGELOG.md", () => {
    const sections = (): string[] =>
      read("CHANGELOG.md")
        .split(/^(?=## \[)/m)
        .filter((s) => /^## \[/.test(s));
    const citing = (): string[] => sections().filter((s) => /\b0037\b/.test(s));
    const unreleased = (): string => citing()[0] ?? "";

    it("cites spec 0037 in exactly one section", () => {
      expect(citing()).to.have.lengthOf(1);
    });

    it("says it is an Orca plugin, that 0.1.0 is its first version, and that catalog install is not yet exercised", () => {
      const flat = unreleased().replace(/\s+/g, " ");
      expect(flat).to.match(/Orca/);
      expect(flat).to.match(/orca-plugin\//);
      expect(flat).to.match(/0\.1\.0[^.]*first version/i);
      expect(flat).to.match(/not yet exercised/i);
      expect(flat).to.include("orca plugin dev load orca-plugin");
      expect(flat).to.not.match(/no release yet/i);
      expect(flat).to.not.include("0.0.0");
    });

    it("does not repeat spec 0037 outside that section", () => {
      const rest = read("CHANGELOG.md").replace(unreleased(), "");
      expect(rest).to.not.match(/\b0037\b/);
    });
  });

  describe("README.md", () => {
    const orca = (): string => section(read("README.md"), /^### Orca plugin/, 3);
    const flat = (): string => orca().replace(/\s+/g, " ");

    it("has an Orca plugin section directly after the VS Code Spec Explorer section", () => {
      const headings = read("README.md").split("\n").filter((l) => /^### /.test(l));
      const vs = headings.findIndex((h) => /VS Code extension/.test(h));
      expect(vs).to.be.greaterThan(-1);
      expect(headings[vs + 1]).to.match(/^### Orca plugin/);
    });

    it("says what the plugin is and links its README", () => {
      expect(flat()).to.include("Orca");
      expect(flat()).to.include("specs/");
      expect(orca()).to.include("](./orca-plugin/README.md)");
    });

    it("names the manifest version as the current one and gives the local development route that was exercised", () => {
      const { version } = JSON.parse(read("orca-plugin/orca-plugin.json")) as { version: string };
      expect(flat()).to.include(`The current version is ${version}.`);
      expect(flat()).to.not.match(/no release yet/i);
      expect(flat()).to.include("orca plugin dev load orca-plugin");
    });

    it("does not promise a catalog install or a latency", () => {
      expect(flat()).to.match(/catalog[^.]*not yet exercised|not yet exercised[^.]*catalog/i);
      expect(flat()).to.not.match(/Settings\s*>\s*Plugins/i);
      expect(flat()).to.not.match(/\b\d+\s*(ms|milliseconds?|seconds?|s)\b/i);
      expect(flat()).to.not.match(/instant|real-?time|immediately/i);
    });

    it("keeps the VS Code section intact", () => {
      const vs = section(read("README.md"), /^### VS Code extension/, 3);
      expect(vs).to.include("aiadev Spec Explorer");
      expect(vs).to.include("./vscode-extension/README.md");
    });
  });
});
