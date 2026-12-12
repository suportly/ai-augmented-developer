import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

// Checks the worker and the panel against Orca's real typings (`const a: Activate = activate`).
// The typings are generated, never committed: `orca plugin types .` (inside orca-plugin/, or
// `orca plugin types orca-plugin` from the repo root) writes them to the git-ignored `.orca/`.
// Without them this test skips, so a clean clone stays green.
const pluginRoot = path.resolve(__dirname, "..", "..");

describe("worker and panel against the real Orca typings", () => {
  it("compile with tsconfig.orca.json (Activate contract)", function () {
    this.timeout(70000);
    if (!fs.existsSync(path.join(pluginRoot, ".orca", "types", "tsconfig.json"))) {
      this.skip(); // run `orca plugin types orca-plugin` to generate .orca/types
    }
    const tsc = path.join(pluginRoot, "node_modules", "typescript", "bin", "tsc");
    const r = spawnSync(process.execPath, [tsc, "-p", "tsconfig.orca.json"], {
      cwd: pluginRoot,
      encoding: "utf8",
      timeout: 60000,
    });
    expect(r.status, `tsc exited ${r.status}\n${r.stdout}\n${r.stderr}`).to.equal(0);
  });
});
