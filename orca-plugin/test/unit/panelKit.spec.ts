import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parseTestReport } from "../helpers/testReport";

// Runs the panel's own tests (src/panel.test.tsx, written against Orca's `orca/testing` kit) through
// `orca plugin test --json`: the kit presses real Tree items on Orca's own runtime, which neither
// mocha nor `orca plugin check` can do. The exit code alone could hide a test that never ran, so the
// spec also reads the runner's report (stderr with --json) and requires every test of the file, and a
// fixed list of key behaviours, to be reported as passed. The report format is Node's choice, not
// ours (TAP or `spec` by version, and `orca plugin test` cannot fix it), so parseTestReport reads both. Skips when the Orca CLI is not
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
  // T028: live updates, remount, stale answers, open errors, the open race, the heartbeat.
  "live: a specs.changed makes the panel ask for the list again",
  "live: the event is a hint, the list is what is drawn",
  "remount: a panel that just mounted asks for the list without waiting for any event",
  "stale: an answer with a lower rev than the one shown is dropped",
  "stale: an answer with the same rev is the same data",
  "stale: a new worker run (another epoch) restarts rev at 0 and is NOT dropped",
  "a burst of events while a request is in flight makes one more request",
  "a spec that was open and then went away comes back closed",
  "open-error: a missing file shows the message AND asks for the list again",
  "open-error: an invalid spec also refreshes the list",
  "open-error: a host failure or a failed request shows its message but does not refetch",
  "open race: the answer of an older open never overwrites the error of a newer one",
  "open race: a late failure of an older open does not mark a newer open that worked",
  "heartbeat: a specs.list every minute keeps the worker alive, and stops when the panel closes",
  "heartbeat: a remount does not stack a second timer on the first",
  "the requests carry a time limit well above the worker wait",
  "a refresh that fails keeps the list on screen, and a burst of events does not become a loop",
  "events that fall inside the backoff are owed",
  "the heartbeat is a heartbeat: it does not queue behind a request in flight",
  "a new press clears the previous open error at once",
  "the panel module exports only what Orca reads",
  "valid, malformed, valid: a malformed answer is reported",
  "an answer that is not an object is a failed load",
  "a null answer while a list is shown keeps the list and does not loop",
  "an answer that arrives after the panel closed changes nothing and throws nothing",
];

describe("panel.test.tsx through `orca plugin test`", () => {
  let status: number | null;
  let result: { code?: number; files?: string[] };
  let ok: string[];
  let notOk: string[];
  let skipped: string[];

  before(function () {
    this.timeout(70000);
    if (!fs.existsSync(ORCA_CLI)) this.skip();
    const r = spawnSync(ORCA_CLI, ["plugin", "test", pluginRoot, "--json"], { encoding: "utf8", timeout: 60000 });
    status = r.status;
    result = (JSON.parse(r.stdout) as { result: { code?: number; files?: string[] } }).result;
    ({ ok, notOk, skipped } = parseTestReport(r.stderr));
  });

  it("exits 0 with no failing test, and ran the panel's test file", () => {
    expect(status, "orca plugin test exit code").to.equal(0);
    expect(result.code).to.equal(0);
    expect(notOk).to.deep.equal([]);
    expect(skipped, "no test skipped or todo").to.deep.equal([]);
    expect(result.files).to.include("src/panel.test.tsx");
  });

  it("reports every test of src/panel.test.tsx as ok (none skipped silently)", () => {
    const source = fs.readFileSync(path.join(pluginRoot, "src", "panel.test.tsx"), "utf8");
    const declared = [...source.matchAll(/^test\('([^']+)'/gm)].map((m) => m[1]);
    expect(declared.length, "the file declares tests").to.be.greaterThan(25);
    expect(ok.slice().sort()).to.deep.equal(declared.slice().sort());
  });

  for (const name of KEY_CASES) {
    it(`ran and passed: ${name}`, () => {
      expect(ok.some((title) => title.includes(name)), `no passing test named like "${name}"`).to.equal(true);
    });
  }
});

describe("parseTestReport (the two reporter formats of `node --test`)", () => {
  const tap = [
    "TAP version 13",
    "# Subtest: asks for specs.list once on mount (the open keys live in the panel)",
    "ok 1 - asks for specs.list once on mount (the open keys live in the panel)",
    "  ---",
    "  duration_ms: 55.87425",
    "  ...",
    "not ok 2 - pressing a spec opens it",
    "  ---",
    "  error: 'boom'",
    "  ...",
    "ok 3 - heartbeat: a remount does not stack a second timer # SKIP not yet",
    "ok 4 - later todo # TODO later",
    "1..4",
    "# tests 4",
  ].join("\n");

  const spec = [
    "(node:5855) [DEP0205] DeprecationWarning: `module.register()` is deprecated.",
    "\u001b[32m✔ asks for specs.list once on mount (the open keys live in the panel) (55.87425ms)\u001b[39m",
    "\u001b[31m✖ pressing a spec opens it (13.955166ms)\u001b[39m",
    "﹣ heartbeat: a remount does not stack a second timer (0.2ms) # SKIP not yet",
    "✔ stale: an answer with the same rev is the same data (4ms)",
    "ℹ tests 4",
    "ℹ pass 2",
    "",
    "✖ failing tests:",
    "",
    "test at src/panel.test.tsx:10:1",
    "✖ pressing a spec opens it (13.955166ms)",
    "  AssertionError: boom",
  ].join("\n");

  it("reads TAP: ok, not ok and skip/todo directives, ignoring indented detail and the plan", () => {
    expect(parseTestReport(tap)).to.deep.equal({
      ok: ["asks for specs.list once on mount (the open keys live in the panel)"],
      notOk: ["pressing a spec opens it"],
      skipped: ["heartbeat: a remount does not stack a second timer", "later todo"],
    });
  });

  it("reads the spec reporter: marks, colours, durations, skip, and a failure listed twice only once", () => {
    expect(parseTestReport(spec)).to.deep.equal({
      ok: ["asks for specs.list once on mount (the open keys live in the panel)", "stale: an answer with the same rev is the same data"],
      notOk: ["pressing a spec opens it"],
      skipped: ["heartbeat: a remount does not stack a second timer"],
    });
  });

  it("does not take the failing tests header, summary lines or noise for tests", () => {
    const r = parseTestReport("✖ failing tests:\nℹ pass 3\n- just a dash\n  ✔ nested (1ms)\n    ok 1 - nested tap\nrandom");
    expect(r).to.deep.equal({ ok: [], notOk: [], skipped: [] });
  });

  it("gives the same names from both formats for the same run", () => {
    const names = ["a", "b: c (d)", "e"];
    const asTap = names.map((n, i) => `ok ${i + 1} - ${n}`).join("\n");
    const asSpec = names.map((n, i) => `✔ ${n} (${i}.5ms)`).join("\n");
    expect(parseTestReport(asTap).ok).to.deep.equal(names);
    expect(parseTestReport(asSpec).ok).to.deep.equal(names);
  });
});
