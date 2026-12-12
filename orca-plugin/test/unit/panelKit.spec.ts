import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

// Runs the panel's own tests (src/panel.test.tsx, written against Orca's `orca/testing` kit) through
// `orca plugin test --json`: the kit presses real Tree items on Orca's own runtime, which neither
// mocha nor `orca plugin check` can do. The exit code alone could hide a test that never ran, so the
// spec also reads the runner's TAP output (stderr with --json) and requires every test of the file,
// and a fixed list of key behaviours, to be reported as `ok`. Skips when the Orca CLI is not
// installed (like manifest.spec.ts and panelCheck.spec.ts), which is always the case in CI.
const pluginRoot = path.resolve(__dirname, "..", "..");
const ORCA_CLI = "/Applications/Orca.app/Contents/Resources/bin/orca";

/** Behaviours the panel must prove through real presses; matched as substrings of the test names. */
const KEY_CASES = [
  "asks for specs.list once on mount",
  "pressing a spec opens it",
  "toggling a spec opens and closes it",
  "pressing a leaf asks the worker to open it with the raw ids",
  "pressing a group folds it and unfolds it again",
  "a refused open shows its fixed message",
  "a failing request (not a refusal) is the unknown reason",
  "empty and remote are messages",
  "a list that failed to load offers Retry",
  "a spec that the cap leaves no room to open stays closed",
  "the first thing drawn, before any list arrives, is the loading text",
  "ids with characters the key escapes reach the worker as they are",
];

describe("panel.test.tsx through `orca plugin test`", () => {
  let status: number | null;
  let result: { code?: number; files?: string[] };
  let ok: string[];
  let notOk: string[];

  before(function () {
    this.timeout(70000);
    if (!fs.existsSync(ORCA_CLI)) this.skip();
    const r = spawnSync(ORCA_CLI, ["plugin", "test", pluginRoot, "--json"], { encoding: "utf8", timeout: 60000 });
    status = r.status;
    result = (JSON.parse(r.stdout) as { result: { code?: number; files?: string[] } }).result;
    const tap = r.stderr.split("\n");
    ok = tap.flatMap((line) => /^ok \d+ - (.+)$/.exec(line)?.[1] ?? []);
    notOk = tap.flatMap((line) => /^not ok \d+ - (.+)$/.exec(line)?.[1] ?? []);
  });

  it("exits 0 with no failing test, and ran the panel's test file", () => {
    expect(status, "orca plugin test exit code").to.equal(0);
    expect(result.code).to.equal(0);
    expect(notOk).to.deep.equal([]);
    expect(result.files).to.include("src/panel.test.tsx");
  });

  it("reports every test of src/panel.test.tsx as ok (none skipped silently)", () => {
    const source = fs.readFileSync(path.join(pluginRoot, "src", "panel.test.tsx"), "utf8");
    const declared = [...source.matchAll(/^test\('([^']+)'/gm)].map((m) => m[1]);
    expect(declared.length, "the file declares tests").to.be.greaterThan(10);
    expect(ok.slice().sort()).to.deep.equal(declared.slice().sort());
  });

  for (const name of KEY_CASES) {
    it(`ran and passed: ${name}`, () => {
      expect(ok.some((title) => title.includes(name)), `no passing test named like "${name}"`).to.equal(true);
    });
  }
});
