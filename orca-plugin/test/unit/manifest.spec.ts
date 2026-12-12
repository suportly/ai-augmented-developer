import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

// The manifest is the plugin's contract with Orca: what it runs, what it may touch.
// Capabilities are asserted as an exact set so any new access shows up as a test failure
// (and therefore in review), never silently.
const pluginRoot = path.resolve(__dirname, "..", "..");
const ORCA_CLI = "/Applications/Orca.app/Contents/Resources/bin/orca";

interface Manifest {
  manifestVersion?: number;
  id?: string;
  publisher?: string;
  name?: string;
  version?: string;
  description?: string;
  engines?: { orca?: string };
  execution?: string;
  pluginApi?: number;
  main?: string;
  contributes?: {
    panels?: { id?: string; title?: string; icon?: string; entry?: string; ui?: string }[];
    events?: { on?: string }[];
    [key: string]: unknown;
  };
  capabilities?: { kind?: string }[];
  settings?: unknown;
  storage?: unknown;
  [key: string]: unknown;
}

function readManifest(): Manifest {
  return JSON.parse(fs.readFileSync(path.join(pluginRoot, "orca-plugin.json"), "utf8")) as Manifest;
}

describe("orca-plugin.json", () => {
  it("declares the v2 trusted-worker profile with the expected identity", () => {
    const m = readManifest();
    expect(m.manifestVersion).to.equal(2);
    expect(m.execution).to.equal("trusted-worker");
    expect(m.id).to.equal("aiadev-spec-explorer");
    expect(m.id).to.not.match(/^orca-/);
    expect(m).to.not.have.property("publisher");
    expect(m.name).to.be.a("string").and.not.equal("");
    expect(m.description).to.be.a("string").and.not.equal("");
    expect(m.engines?.orca).to.equal(">=1.4.259");
    expect(m.pluginApi).to.equal(1);
    expect(m.main).to.equal("src/worker.ts");
  });

  it("keeps version in step with package.json", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(pluginRoot, "package.json"), "utf8")) as {
      version: string;
    };
    expect(readManifest().version).to.equal(pkg.version);
  });

  it("contributes one components panel and exactly the three workspace events", () => {
    const m = readManifest();
    const panels = m.contributes?.panels ?? [];
    expect(panels).to.have.length(1);
    expect(panels[0].ui).to.equal("components");
    expect(panels[0].entry).to.equal("src/panel.tsx");
    expect(panels[0].id).to.be.a("string").and.not.equal("");
    expect(panels[0].title).to.be.a("string").and.not.equal("");
    const events = (m.contributes?.events ?? []).map((e) => e.on).sort();
    expect(events).to.deep.equal(["workspace.changed", "workspace.created", "workspace.removed"]);
  });

  it("asks for exactly workspace:read and workspace:write", () => {
    const kinds = (readManifest().capabilities ?? []).map((c) => c.kind).sort();
    expect(kinds).to.deep.equal(["workspace:read", "workspace:write"]);
  });

  it("declares no settings or storage (ADR-7)", () => {
    const m = readManifest();
    expect(m).to.not.have.property("settings");
    expect(m).to.not.have.property("storage");
    expect(m.contributes ?? {}).to.not.have.property("settings");
    expect(m.contributes ?? {}).to.not.have.property("hooks");
  });

  it("points main and the panel entry at files that exist", () => {
    const m = readManifest();
    const files = [m.main, ...(m.contributes?.panels ?? []).map((p) => p.entry)];
    for (const rel of files) {
      expect(rel, "path declared in manifest").to.be.a("string");
      expect(fs.existsSync(path.join(pluginRoot, rel as string)), `${rel} exists`).to.equal(true);
    }
  });

  it("passes `orca plugin validate` (exit 0)", function () {
    this.timeout(70000);
    runOrca(this, "validate");
  });

  it("passes `orca plugin check` (panel renders, exit 0)", function () {
    this.timeout(70000);
    runOrca(this, "check");
  });
});

// Runs `orca plugin <sub> <absolute plugin root>`; skips when the Orca CLI is not installed
// (the CI job that has Orca decides).
function runOrca(ctx: Mocha.Context, sub: "validate" | "check"): void {
  if (!fs.existsSync(ORCA_CLI)) {
    ctx.skip();
  }
  const r = spawnSync(ORCA_CLI, ["plugin", sub, pluginRoot], {
    encoding: "utf8",
    timeout: 60000,
  });
  expect(
    r.status,
    `orca plugin ${sub} exited ${r.status}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`,
  ).to.equal(0);
}
