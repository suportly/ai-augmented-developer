import { expect } from "chai";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

// Guards the committed copy in src/vendor against drift from vscode-extension/src.
// Fix a failure with `npm run sync-vendor` (inside orca-plugin/) and commit the result.
describe("vendored parsers", () => {
  it("src/vendor matches vscode-extension/src (sync-vendor --check)", () => {
    const root = path.resolve(__dirname, "..", "..");
    const r = spawnSync(process.execPath, ["scripts/sync-vendor.mjs", "--check"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(
      r.status,
      `sync-vendor --check exited ${r.status}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`,
    ).to.equal(0);
  });
});
