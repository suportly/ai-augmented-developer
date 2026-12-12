// T034 (Art. IV, evidence over claims): the evidence of the real Orca run is committed under
// specs/0037-orca-spec-explorer/evidence/ and this spec keeps it honest: a real PNG, the commands with
// their exit codes, the version and OS, the two measurements the spec asks for, and nothing personal.
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "mocha";

const EVIDENCE = join(__dirname, "..", "..", "..", "specs", "0037-orca-spec-explorer", "evidence");
const PNG = join(EVIDENCE, "panel.png");
const COMMANDS = join(EVIDENCE, "commands.txt");

const text = (): string => readFileSync(COMMANDS, "utf8");

describe("evidence of the real Orca run (T034)", () => {
  it("panel.png exists, is a PNG and is not empty", () => {
    assert.ok(existsSync(PNG), "evidence/panel.png must exist");
    const bytes = readFileSync(PNG);
    assert.ok(bytes.length > 20_000, `a drawn panel is bigger than a placeholder, got ${bytes.length} bytes`);
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it("commands.txt records the Orca version and the operating system", () => {
    assert.ok(existsSync(COMMANDS), "evidence/commands.txt must exist");
    assert.match(text(), /orca --version: \d+\.\d+\.\d+/);
    assert.match(text(), /^os: .+/m);
  });

  it("records validate and check with exit 0, and the shot of the panel", () => {
    const t = text();
    assert.match(t, /\$ orca plugin validate orca-plugin\s+-> exit 0/);
    assert.match(t, /\$ orca plugin check orca-plugin\s+-> exit 0/);
    assert.match(t, /\$ orca plugin shot .*--panel specs\s+-> exit 0/);
    assert.match(t, /settled=True errors=\[\] pendingRequests=0/);
  });

  it("says what Orca did when an artifact of a non-focused worktree was opened (Story 3, scenario 2)", () => {
    const line = text().split("\n").find((l) => l.startsWith("open-nonfocused:"));
    assert.ok(line, "an `open-nonfocused:` line is required");
    assert.match(line, /response=\{"opened": true\}/);
    assert.match(line, /current/, "it says whether the focus moved");
    assert.match(line, /order=/, "it says whether the list reordered");
    assert.doesNotMatch(line, /specs": 0/, "it says the list was not emptied by the focus change");
  });

  it("records the click on a spec whose spec.md was deleted after listing", () => {
    assert.match(text(), /^deleted-spec-click: .*"opened": false/m);
  });

  it("records the measured latency, with a justification when above the 2 s budget", () => {
    const line = text().split("\n").find((l) => l.startsWith("latency-e2e:"));
    assert.ok(line, "a `latency-e2e:` line is required");
    const m = /^latency-e2e: (\d+) ms/.exec(line);
    assert.ok(m, "the value is numeric");
    if (Number(m[1]) > 2000) assert.match(line, /because|justif|budget/i, "above 2000 ms the line must justify it");
  });

  it("keeps the open questions visible instead of hiding them", () => {
    assert.match(text(), /^- not verified:/m);
  });

  it("carries no personal path nor the name of another project (Art. VI)", () => {
    const t = text();
    assert.doesNotMatch(t, /\/Users\//);
    assert.doesNotMatch(t, /\/private\/tmp\//);
    assert.doesNotMatch(t, /alairjt/i);
  });
});
