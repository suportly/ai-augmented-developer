import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";

// Asserts the release procedure for the Orca plugin written in docs/RELEASING.md (spec 0037,
// T032). The release entry in orca-catalog.json needs a commit already present on `main`, so it
// is a manual step after the merge; this spec pins the documentation of that step and the
// state of the repository that depends on it (the first release, 0.1.0, is recorded in d154a6f
// and the catalog step of the CI gates the PR since then). It does not run the Orca CLI.
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const releasingPath = path.join(repoRoot, "docs", "RELEASING.md");
const validatePath = path.join(repoRoot, ".github", "workflows", "validate.yml");
const orcaWorkflowPath = path.join(repoRoot, ".github", "workflows", "orca-plugin.yml");
const markdownlintConfigPath = path.join(repoRoot, ".markdownlint-cli2.jsonc");
const fixturesDir = path.join(repoRoot, "orca-plugin", "test", "fixtures");

const HEADING = "## Releasing the Orca plugin";

function read(p: string): string {
  return fs.readFileSync(p, "utf8");
}

// The text of the Orca plugin section: from its H2 to the next H2 (or the end of the file).
function section(): string {
  const text = read(releasingPath);
  const start = text.indexOf(`\n${HEADING}\n`);
  expect(start, `docs/RELEASING.md has the section "${HEADING}"`).to.be.greaterThan(-1);
  const rest = text.slice(start + 1 + HEADING.length);
  const next = rest.search(/\n## /);
  return next === -1 ? rest : rest.slice(0, next);
}

// Whitespace-insensitive match: the Markdown may wrap lines anywhere.
function flat(s: string): string {
  return s.replace(/\s+/g, " ");
}

describe("docs/RELEASING.md: Orca plugin section", () => {
  it("has its own H2 section and the intro links to it", () => {
    section();
    const intro = read(releasingPath).split(HEADING)[0];
    expect(flat(intro), "the intro says the plugin is released by hand").to.match(/The Orca plugin \(`orca-plugin\/`\) is the exception: no workflow publishes it/);
    expect(intro, "the intro links to the section").to.include("(#releasing-the-orca-plugin)");
  });

  it("names the tag orca-plugin-v<version>", () => {
    expect(section()).to.include("orca-plugin-v<version>");
  });

  it("gives the release-entry command on the plugin folder", () => {
    expect(section()).to.include("orca plugin release-entry orca-plugin");
  });

  it("explains that a later commit updates the catalog entry (the hash only exists after the plugin commit)", () => {
    const s = flat(section());
    expect(s).to.match(/a later commit updates the catalog entry/i);
    expect(s).to.match(/hash|contentHash/);
    expect(s, "the entry is pasted from the command").to.match(/\bpaste\b/i);
    expect(s, "and never written by hand").to.match(/do not write [^.]*by hand/i);
  });

  it("requires the full 40-character commit, never a tag or branch", () => {
    const s = flat(section());
    expect(s).to.match(/full 40-character commit/i);
    expect(s).to.match(/never a tag or branch/i);
  });

  it("states that the entry needs a commit already on main (squash merge: do it after the merge)", () => {
    const s = flat(section());
    expect(s).to.match(/already on `main`/i);
    expect(s).to.match(/squash/i);
  });

  it("records the history: the first release was recorded in d154a6f and the catalog step has gated the PR since", () => {
    const s = flat(section());
    expect(s).to.match(
      /the first release \(0\.1\.0\) was recorded on 2026-12-12 in commit d154a6f; since then the catalog step.{0,80}gates the PR/,
    );
    // The complaint stays as the measured "before" state, not as the current one.
    expect(s).to.include("plugins[0]: releases: is required");
    expect(s).to.match(/before (it|the first release)[^.]*exited 2/i);
    expect(s, "main's catalog is no longer described as invalid").to.not.match(/is invalid for Orca/i);
    expect(s).to.not.match(/Until that later commit lands/i);
  });

  it("lists the follow-ups to do once the entry exists, in the real files", () => {
    const s = section();
    expect(s, "drop continue-on-error from the catalog step").to.include("continue-on-error");
    expect(s).to.include(".github/workflows/orca-plugin.yml");
    expect(s, "flip the assertion in the CI workflow spec").to.include("ciWorkflow.spec.ts");
    expect(s, "flip the catalog spec to exit 0").to.include("catalog.spec.ts");
    expect(flat(s)).to.match(/exit 0/);
  });

  it("no longer calls the catalog gate in CI informational", () => {
    const s = flat(section());
    expect(s).to.not.match(/informational/i);
    expect(s).to.not.match(/it does not gate the merge/i);
  });

  it("only mentions files that exist (the follow-up checklist is not made up)", () => {
    const s = section();
    for (const rel of [
      ".github/workflows/orca-plugin.yml",
      "orca-plugin/test/unit/ciWorkflow.spec.ts",
      "orca-plugin/test/unit/catalog.spec.ts",
      "orca-catalog.json",
    ]) {
      expect(fs.existsSync(path.join(repoRoot, rel)), `${rel} exists`).to.equal(true);
    }
    expect(s).to.include("orca-catalog.json");
  });

  it("is honest about what was and was not exercised", () => {
    const s = flat(section());
    expect(s, "the real release-entry run is recorded as exercised").to.match(
      /`release-entry` was run for real on f638604.{0,60}produced the 0\.1\.0 entry/,
    );
    expect(s).to.include("Not exercised yet");
    expect(s, "installing from the catalog inside Orca is still unexercised").to.match(
      /Not exercised yet: installing from the catalog in Orca, and whether CI notices an entry that is out of date with the content of `orca-plugin\/`/,
    );
    expect(s, "the CI only validates the format").to.match(/The CI catalog check only validates the format/);
    expect(s, "no longer lists the release-entry run as unexercised").to.not.match(
      /Not exercised yet: a real run of/,
    );
  });

  it("says that README and CHANGELOG edits after a release do not change what users install", () => {
    const s = flat(section());
    expect(s).to.match(/do not change what users install/i);
    expect(s, "because the entry pins the release commit").to.include("f638604");
  });

  it("marks the 'commit already on main' rule as inferred, not read from --help", () => {
    expect(flat(section())).to.match(/inferred, not read from `--help`/);
  });

  it("says release-entry hashes the committed HEAD, not the working tree", () => {
    const s = flat(section());
    expect(s).to.match(/hashes the files of the \*\*committed `HEAD`\*\*, not the working tree/);
  });

  it("orders the steps tag, then release-entry, then validate", () => {
    const s = section();
    const tag = s.indexOf("git tag -a orca-plugin-v<version>");
    const entry = s.indexOf("orca plugin release-entry orca-plugin");
    const validate = s.indexOf("orca plugin validate .\n");
    expect(tag, "tag command").to.be.greaterThan(-1);
    expect(entry, "release-entry command").to.be.greaterThan(tag);
    expect(validate, "validate command after release-entry").to.be.greaterThan(entry);
  });

  it("runs orca plugin validate . on the PR branch before merging", () => {
    const s = flat(section());
    expect(s).to.match(/On the branch of that PR, \*\*before merging\*\*/);
    expect(s).to.match(/exit 0 with no complaints/);
    expect(s).to.match(/Merge only after it passes/);
  });

  it("puts the plugin README and CHANGELOG edits before the tag, not in the post-release checklist", () => {
    const s = section();
    expect(s.indexOf("### First release only"), "checklist heading").to.be.greaterThan(-1);
    const checklist = s.slice(s.indexOf("### First release only"));
    const routine = s.slice(s.indexOf("### Routine release"), s.indexOf("### First release only"));
    expect(flat(routine)).to.match(/orca-plugin\/README\.md[^.]*CHANGELOG\.md[^.]*version/);
    expect(checklist).to.not.include("orca-plugin/README.md");
    expect(checklist).to.not.include("orca-plugin/CHANGELOG.md");
    expect(flat(checklist), "the checklist runs after the catalog PR is merged").to.match(
      /follow-up PR \*\*after\*\* the step 4 PR is merged/,
    );
  });

  it("has the whole 'First release only' checklist done, matching the workflow: the catalog step no longer has continue-on-error", () => {
    const s = section();
    const checklist = s.slice(s.indexOf("### First release only"));
    expect(checklist, "no open item").to.not.match(/^- \[ \]/m);
    expect((checklist.match(/^- \[x\]/gm) ?? []).length, "five items, all done").to.equal(5);
    // Each item is true of the repository: the step exists and does not carry the flag.
    const wf = read(orcaWorkflowPath);
    expect(wf).to.match(/- name: Validate the catalog root\n/);
    expect(wf).to.not.match(/Validate the catalog root[^\n]*\n\s+continue-on-error/);
    expect(wf).to.not.match(/^\s*continue-on-error:/m);
  });
});

describe("validate.yml fixtures exclusion", () => {
  it("covers orca-plugin/test/fixtures in markdownlint and the link check if the directory exists", function () {
    if (!fs.existsSync(fixturesDir)) {
      // Condition of the task: nothing to exclude while the directory does not exist.
      console.log("      (orca-plugin/test/fixtures does not exist: no exclusion required)");
      this.skip();
    }
    const lint = read(markdownlintConfigPath);
    expect(lint, "markdownlint ignores orca-plugin/test/fixtures").to.match(
      /"orca-plugin\/test\/fixtures\/?"/,
    );
    expect(read(validatePath), "link check excludes orca-plugin/test/fixtures").to.include(
      "--exclude-path orca-plugin/test/fixtures",
    );
  });

  it("keeps the existing vscode-extension fixtures exclusion in the link check", () => {
    expect(read(validatePath)).to.include("--exclude-path vscode-extension/test/fixtures");
  });
});
