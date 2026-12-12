// Reads the top-level test results out of what `node --test` prints, whatever the reporter is.
// `orca plugin test` gives no way to choose it (the `orca` launcher drops NODE_OPTIONS and the runner
// passes no --test-reporter), and Node picks it: TAP up to Node 20-ish when stdout is not a TTY,
// `spec` from Node 23 on. So both shapes are read, tolerantly:
//   TAP:   `ok 3 - name`  /  `not ok 4 - name`  /  `ok 5 - name # SKIP reason`
//   spec:  `✔ name (1.5ms)`  /  `✖ name (1.5ms)`  /  `﹣ name (0.2ms) # SKIP`
// Only unindented lines count: they are the tests of the file itself, not of nested suites, nor the
// YAML/diagnostic detail that follows a result.
export interface TestReport {
  /** Names of the tests that passed, in the order reported. */
  ok: string[];
  /** Names of the tests that failed, once each (the spec reporter lists failures twice). */
  notOk: string[];
  /** Names of the tests skipped or marked todo. */
  skipped: string[];
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;
const TAP_LINE = /^(not ok|ok) \d+ - (.+)$/;
const SPEC_LINE = /^(✔|✖|﹣|-) (.+)$/;
const DIRECTIVE = /\s+#\s*(SKIP|TODO)\b.*$/i;
const DURATION = /\s+\(\d+(?:\.\d+)?ms\)$/;

export function parseTestReport(text: string): TestReport {
  const report: TestReport = { ok: [], notOk: [], skipped: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(ANSI, "");
    let passed: boolean;
    let rest: string;
    const tap = TAP_LINE.exec(line);
    const spec = tap ? null : SPEC_LINE.exec(line);
    if (tap) {
      passed = tap[1] === "ok";
      rest = tap[2];
    } else if (spec) {
      passed = spec[1] === "✔";
      rest = spec[2];
    } else continue;
    const directive = DIRECTIVE.test(rest);
    const name = rest.replace(DIRECTIVE, "").replace(DURATION, "").trim();
    // The spec reporter ends with `✖ failing tests:` before it repeats each failure.
    if (spec && /^failing tests:?$/.test(name)) continue;
    // A lone `-` is not a spec result unless it carries the skip directive.
    if (spec && spec[1] === "-" && !directive) continue;
    if (directive || (spec && spec[1] === "﹣") || (spec && spec[1] === "-")) report.skipped.push(name);
    else if (passed) report.ok.push(name);
    else if (!report.notOk.includes(name)) report.notOk.push(name);
  }
  return report;
}
