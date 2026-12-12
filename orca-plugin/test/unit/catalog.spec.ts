import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

// The catalog is how this repository distributes the plugin: Orca reads orca-catalog.json at the
// repository root and installs only the directory named by source.path. The release entry
// (full commit + contentHash) is added later by the release task because it needs a published
// commit, so these tests deliberately assert that no `releases` exist yet.
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const catalogPath = path.join(repoRoot, "orca-catalog.json");
const ORCA_CLI = "/Applications/Orca.app/Contents/Resources/bin/orca";
// Repository owner (lowercase) derived from the canonical GitHub URL; Orca names the publisher
// after the owner for catalog installs.
const OWNER = "suportly";
const REPO_URL = "https://github.com/suportly/ai-augmented-developer.git";

interface CatalogPlugin {
  id?: string;
  source?: { kind?: string; url?: string; ref?: string; path?: string };
  releases?: unknown;
  [key: string]: unknown;
}
interface Catalog {
  plugins?: CatalogPlugin[];
  [key: string]: unknown;
}

function readCatalog(): Catalog {
  return JSON.parse(fs.readFileSync(catalogPath, "utf8")) as Catalog;
}

function entry(): CatalogPlugin {
  const plugins = readCatalog().plugins ?? [];
  expect(plugins, "catalog lists exactly one plugin").to.have.length(1);
  return plugins[0];
}

describe("orca-catalog.json", () => {
  it("lists the plugin as <repository owner>.<manifest id>", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "orca-plugin", "orca-plugin.json"), "utf8"),
    ) as { id: string };
    expect(entry().id).to.equal(`${OWNER}.aiadev-spec-explorer`);
    expect(entry().id).to.equal(`${OWNER}.${manifest.id}`);
    expect(readCatalog().owner, "catalog owner is the repository owner").to.equal(OWNER);
  });

  it("points at this repository by git, on main, under orca-plugin", () => {
    const { source } = entry();
    expect(source?.kind).to.equal("git");
    expect(source?.url).to.equal(REPO_URL);
    expect(source?.url, "no credentials in the URL").to.not.match(/@/);
    expect(source?.url).to.match(/^https:\/\//);
    expect(source?.ref).to.equal("main");
    expect(source?.path).to.equal("orca-plugin");
  });

  it("has a source.path that exists on disk with a manifest whose id matches the key suffix", () => {
    const { id, source } = entry();
    const dir = path.join(repoRoot, source?.path ?? "<missing>");
    expect(fs.statSync(dir).isDirectory(), `${dir} is a directory`).to.equal(true);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "orca-plugin.json"), "utf8")) as {
      id: string;
    };
    expect(id?.slice(id.indexOf(".") + 1)).to.equal(manifest.id);
  });

  it("is valid in every respect except the release that the release task adds", function () {
    // The Orca validator requires at least one pinned release per plugin, and a release needs a
    // published commit and contentHash, so this catalog is intentionally incomplete until the
    // release task (T032) pastes `orca plugin release-entry orca-plugin` into `releases`. Until
    // then exit 2 with that single complaint proves everything else about the format is right.
    // T032 flips this to exit 0 with no complaint.
    this.timeout(70000);
    if (!fs.existsSync(ORCA_CLI)) {
      console.log(`      (skipped: Orca CLI not found at ${ORCA_CLI})`);
      this.skip();
    }
    const r = spawnSync(ORCA_CLI, ["plugin", "validate", repoRoot], {
      encoding: "utf8",
      timeout: 60000,
      cwd: repoRoot,
    });
    const out = `stdout:\n${r.stdout}\nstderr:\n${r.stderr}`;
    expect(r.status, `orca plugin validate exited ${r.status}\n${out}`).to.equal(2);
    const problems = `${r.stdout}\n${r.stderr}`
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.trim());
    expect(problems, out).to.deep.equal(["- plugins[0]: releases: is required"]);
  });
});
