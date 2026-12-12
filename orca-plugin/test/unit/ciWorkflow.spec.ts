import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";

// Reads .github/workflows/orca-plugin.yml and asserts its shape. The YAML parser is js-yaml
// (declared as a devDependency); it is loaded with require() because no type package is installed.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const yaml = require("js-yaml") as { load(text: string): unknown };

const repoRoot = path.resolve(__dirname, "..", "..", "..");
const workflowPath = path.join(repoRoot, ".github", "workflows", "orca-plugin.yml");

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  "working-directory"?: string;
  "continue-on-error"?: boolean;
}
interface Job {
  permissions?: Record<string, string> | string;
  needs?: string | string[];
  defaults?: { run?: { "working-directory"?: string } };
  env?: Record<string, string>;
  steps: Step[];
}
interface Trigger {
  paths?: string[];
}
interface Workflow {
  permissions?: Record<string, string> | string;
  env?: Record<string, string>;
  on: Record<string, Trigger | null>;
  jobs: Record<string, Job>;
}

const PLUGIN_RUN = 'pnpm run validate:plugin "$GITHUB_WORKSPACE/repo/orca-plugin"';
const CATALOG_RUN = 'pnpm run validate:plugin "$GITHUB_WORKSPACE/repo"';

let raw = "";
let wf: Workflow;

function runs(job: Job): string[] {
  return job.steps.map((s) => s.run).filter((r): r is string => typeof r === "string");
}
function stepRunning(job: Job, needle: string): Step | undefined {
  return job.steps.find((s) => typeof s.run === "string" && s.run.includes(needle));
}
function nodeVersion(job: Job): string {
  const step = job.steps.find((s) => s.uses?.startsWith("actions/setup-node@"));
  return String(step?.with?.["node-version"]);
}
// The job that checks out stablyai/orca to validate with its own validator.
function validateJob(): Job {
  const job = Object.values(wf.jobs).find((j) =>
    j.steps.some((s) => s.uses?.startsWith("actions/checkout@") && s.with?.repository === "stablyai/orca"),
  );
  expect(job, "job de validação (checkout de stablyai/orca)").to.not.equal(undefined);
  return job as Job;
}
function fastJob(): Job {
  const job = Object.values(wf.jobs).find((j) => runs(j).some((r) => r.includes("npm ci")));
  expect(job, "job rápido (npm ci)").to.not.equal(undefined);
  return job as Job;
}

describe("orca-plugin CI workflow", () => {
  before(() => {
    expect(fs.existsSync(workflowPath), `${workflowPath} deve existir`).to.equal(true);
    raw = fs.readFileSync(workflowPath, "utf8");
    wf = yaml.load(raw) as Workflow;
  });

  it("dispara em push e pull_request por orca-plugin/**, orca-catalog.json e o próprio arquivo", () => {
    for (const event of ["push", "pull_request"]) {
      const paths = wf.on[event]?.paths ?? [];
      expect(paths, event).to.include.members([
        "orca-plugin/**",
        "orca-catalog.json",
        ".github/workflows/orca-plugin.yml",
      ]);
    }
  });

  it("também dispara quando a fonte do vendor ou as fixtures da extensão mudam, em push e em pull_request", () => {
    for (const event of ["push", "pull_request"]) {
      expect(wf.on[event]?.paths ?? [], event).to.include.members([
        "vscode-extension/src/parser/**",
        "vscode-extension/src/model/**",
        "vscode-extension/src/io/filesystem.ts",
        "vscode-extension/test/fixtures/specs/**",
      ]);
    }
  });

  it("push e pull_request usam exatamente a mesma lista de paths", () => {
    expect([...(wf.on.push?.paths ?? [])].sort()).to.deep.equal([...(wf.on.pull_request?.paths ?? [])].sort());
  });

  it("push só em main", () => {
    expect((wf.on.push as { branches?: string[] }).branches).to.deep.equal(["main"]);
  });

  it("permissões mínimas: contents: read no workflow e nenhuma escrita em job algum", () => {
    expect(wf.permissions).to.deep.equal({ contents: "read" });
    for (const [name, job] of Object.entries(wf.jobs)) {
      expect(job.permissions, `permissions do job ${name}`).to.equal(undefined);
    }
    expect(raw).to.not.match(/:\s*write\b/);
  });

  it("todo checkout usa persist-credentials: false", () => {
    for (const [name, job] of Object.entries(wf.jobs)) {
      for (const s of job.steps.filter((x) => x.uses?.startsWith("actions/checkout@"))) {
        expect(s.with?.["persist-credentials"], `checkout em ${name}`).to.equal(false);
      }
    }
  });

  it("job rápido: Node 20, orca-plugin, npm ci, typecheck, test e sync-vendor --check", () => {
    const job = fastJob();
    expect(job.defaults?.run?.["working-directory"]).to.equal("orca-plugin");
    expect(nodeVersion(job)).to.equal("20");
    const r = runs(job).map((x) => x.trim());
    expect(r).to.include.members([
      "npm ci",
      "npm run typecheck",
      "npm test",
      "node scripts/sync-vendor.mjs --check",
    ]);
    expect(r.indexOf("npm ci")).to.be.lessThan(r.indexOf("npm run typecheck"));
  });

  it("o job rápido não depende do de validação (e vice-versa)", () => {
    const fast = fastJob();
    const validate = validateJob();
    expect(fast.needs, "fast.needs").to.equal(undefined);
    expect(validate.needs, "validate.needs").to.equal(undefined);
  });

  it("ORCA_REF é um commit de 40 hexadecimais e o checkout de stablyai/orca usa essa variável", () => {
    const ref = wf.env?.ORCA_REF ?? validateJob().env?.ORCA_REF;
    expect(ref, "ORCA_REF").to.match(/^[0-9a-f]{40}$/);
    const checkout = validateJob().steps.find((s) => s.with?.repository === "stablyai/orca");
    expect(checkout?.with?.ref).to.equal("${{ env.ORCA_REF }}");
    expect(checkout?.with?.path).to.equal("orca");
  });

  it("este repositório é baixado em repo/ com histórico completo", () => {
    const own = validateJob().steps.find(
      (s) => s.uses?.startsWith("actions/checkout@") && s.with?.repository === undefined,
    );
    expect(own, "checkout deste repositório").to.not.equal(undefined);
    expect(own?.with?.path).to.equal("repo");
    expect(own?.with?.["fetch-depth"]).to.equal(0);
  });

  it("job de validação usa Node 24 (engines do Orca)", () => {
    expect(nodeVersion(validateJob())).to.equal("24");
  });

  it("job de validação: pnpm install --frozen-lockfile --ignore-scripts e build:packages, dentro de orca/", () => {
    const job = validateJob();
    const install = stepRunning(job, "pnpm install");
    expect(install, "passo de instalação").to.not.equal(undefined);
    expect(install?.run).to.include("pnpm install --frozen-lockfile --ignore-scripts");
    expect(install?.run).to.include("pnpm run build:packages");
    expect(job.steps.some((s) => s.uses?.startsWith("pnpm/action-setup@"))).to.equal(true);
    const pnpmSteps = job.steps.filter((s) => s.run?.includes("pnpm "));
    expect(pnpmSteps.length).to.be.greaterThan(2);
    for (const s of pnpmSteps) {
      expect(s["working-directory"], s.run).to.equal("orca");
    }
  });

  it("valida o plugin com validate:plugin sobre repo/orca-plugin e esse passo é bloqueante", () => {
    const step = validateJob().steps.find((s) => s.run === PLUGIN_RUN);
    expect(step, "passo validate:plugin sobre orca-plugin").to.not.equal(undefined);
    expect(step?.["continue-on-error"], "continue-on-error do plugin").to.not.equal(true);
  });

  it("valida a raiz do catálogo (repo/) com validate:plugin e esse passo também é bloqueante", () => {
    const step = validateJob().steps.find((s) => s.run === CATALOG_RUN);
    expect(step, "passo validate:plugin sobre a raiz do catálogo").to.not.equal(undefined);
    // The catalog has its 0.1.0 release entry since d154a6f, so the root validation exits 0 and gates
    // the PR. The assertions below read the step itself (its flag and its name), not the comments.
    expect(step?.["continue-on-error"], "continue-on-error do catálogo").to.not.equal(true);
    expect(step?.name ?? "", "nome do passo do catálogo").to.equal("Validate the catalog root");
    // No step of the job may be non-blocking, and the file may not carry the flag in any form.
    for (const s of validateJob().steps) {
      expect(s["continue-on-error"], `continue-on-error em "${s.name ?? s.uses ?? s.run}"`).to.equal(undefined);
    }
    expect(raw).to.not.match(/^\s*continue-on-error:/m);
    // The old wording about an informational step waiting for the release entry is gone.
    expect(raw).to.not.match(/informational/i);
    expect(raw).to.not.match(/expected to fail/i);
    expect(raw).to.not.match(/until the release entry/i);
    // validate:plugin exits 1; exit 2 belongs to the `orca plugin validate` CLI.
    expect(raw).to.not.match(/exits 2/);
  });

  it("o plugin é validado antes do catálogo", () => {
    const steps = validateJob().steps;
    const plugin = steps.findIndex((s) => s.run === PLUGIN_RUN);
    const catalog = steps.findIndex((s) => s.run === CATALOG_RUN);
    expect(plugin).to.be.greaterThan(-1);
    expect(catalog).to.be.greaterThan(plugin);
  });

  it("diz honestamente que os specs que dependem do binário do Orca pulam no CI", () => {
    expect(raw).to.match(/skip/i);
    expect(raw).to.match(/Orca\.app|Orca binary/);
  });

  it(".mocharc.cjs define timeout de 10000 ms (subprocessos dos specs de vendor)", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const cfg = require(path.resolve(__dirname, "..", "..", ".mocharc.cjs")) as { timeout?: number };
    expect(cfg.timeout).to.equal(10000);
  });
});
