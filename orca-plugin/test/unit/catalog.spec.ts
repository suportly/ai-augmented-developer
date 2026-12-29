import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

// The catalog is how this repository distributes the plugin: Orca reads orca-catalog.json at the
// repository root and installs only the directory named by source.path. Each release entry
// (full commit + contentHash) is added after the plugin commit landed on main (it needs a published
// commit); the first release, 0.1.0, is recorded in d154a6f, so the catalog is valid as a whole.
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

interface Release {
  version?: string;
  commit?: string;
  contentHash?: string;
}

function releases(): Release[] {
  const { releases: list } = entry();
  expect(list, "releases is a list").to.be.an("array").and.to.not.have.length(0);
  return list as Release[];
}

// Positive when a is newer than b. Plain x.y.z only.
function compare(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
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

  it("pins every release to a full 40-character commit with a contentHash", () => {
    for (const r of releases()) {
      expect(r.version, "version").to.match(/^\d+\.\d+\.\d+$/);
      expect(r.commit, `${r.version}: commit is a full SHA, never a tag or branch`).to.match(/^[0-9a-f]{40}$/);
      expect(r.contentHash, `${r.version}: contentHash is present`).to.be.a("string").and.to.match(/^[0-9a-f]{64}$/);
    }
  });

  it("lists the releases newest first, without repeats, down to the first one (0.1.0)", () => {
    const versions = releases().map((r) => r.version ?? "");
    for (let i = 1; i < versions.length; i++) {
      expect(compare(versions[i - 1], versions[i]), `${versions[i - 1]} before ${versions[i]}`).to.be.greaterThan(0);
    }
    expect(versions[versions.length - 1], "a published release stays in the list").to.equal("0.1.0");
  });

  it("pins each release to its own commit and content (no entry reuses an older one)", () => {
    for (const field of ["commit", "contentHash"] as const) {
      const values = releases().map((r) => r[field]);
      expect(new Set(values).size, `${field} repeated: ${values.join(", ")}`).to.equal(values.length);
    }
  });

  it("pins no release newer than the manifest (the entry comes after the version bump)", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "orca-plugin", "orca-plugin.json"), "utf8"),
    ) as { version: string };
    expect(compare(releases()[0].version ?? "", manifest.version)).to.be.at.most(0);
  });

  it("is valid as a whole: orca plugin validate . exits 0 with no complaints", function () {
    // The release entry (T032) exists, so the root validation must pass. A complaint here, such as a
    // stale or malformed `releases` entry, fails the test with the validator's own output.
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
    const problems = `${r.stdout}\n${r.stderr}`
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.trim());
    expect(problems, out).to.deep.equal([]);
    expect(r.status, `orca plugin validate exited ${r.status}\n${out}`).to.equal(0);
  });
});
