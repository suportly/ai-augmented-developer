import { expect } from "chai";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { NodeFileSystem } from "../../src/specs/nodeFileSystem";
import { buildSpecModels } from "../../src/vendor/model/aggregate";
import { parseTasks } from "../../src/vendor/parser/tasks";
import type { SpecModel } from "../../src/vendor/parser/types";

/**
 * Paridade com a extensão VS Code (T009, ADR-2): o agregador vendorizado, lendo o disco real
 * pelo NodeFileSystem, tem de dar sobre as MESMAS fixtures os valores que a suíte da extensão
 * afirma.
 *
 * Convenção dos comentários: "ext:" marca uma asserção que repete literalmente o que um teste
 * da extensão afirma (com o nome do teste); "fixture:" marca um valor derivado por leitura do
 * conteúdo da fixture, que nenhum teste da extensão afirma sobre ela; "sintético:" marca dado
 * montado por este teste (não existe na fixture da extensão).
 *
 * As fixtures são diretórios de UMA spec cada, não workspaces; por isso monta-se uma raiz
 * temporária `<tmp>/specs/<fixture>/` com CÓPIAS (o NodeFileSystem recusa symlink).
 *
 * Nota sobre os valores de pipelineState/hasPlan/hasTasks: os testes da extensão sobre fixtures
 * afirmam cabeçalho, tasks e clarificações; o estado do pipeline é afirmado na extensão apenas
 * sobre dados inline (vscode-extension/test/unit/model/{aggregate,pipelineState}.spec.ts). Aqui
 * esses valores são "fixture:": o que a tabela de decisão testada ali dá para os arquivos
 * presentes em cada fixture (nenhuma traz plan.md).
 */

const FIXTURES = path.resolve(__dirname, "../../../vscode-extension/test/fixtures/specs");
const FIXTURE_NAMES = ["canonical", "with-clarifications", "malformed-task-status", "missing-status", "bom-crlf"];

/** Monta `<tmp>/specs/<dest>/` com CÓPIAS das fixtures (o NodeFileSystem recusa symlink). */
function makeRoot(prefix: string, copies: ReadonlyArray<readonly [fixture: string, dest: string]>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    for (const [fixture, dest] of copies) {
      fs.cpSync(path.join(FIXTURES, fixture), path.join(dir, "specs", dest), { recursive: true });
    }
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  return dir;
}

async function build(dir: string): Promise<SpecModel[]> {
  return buildSpecModels(new NodeFileSystem(), [{ name: "ws", fsPath: dir }], "specs");
}

function byDir(models: SpecModel[], dir: string): SpecModel {
  const found = models.find((m) => m.specDirName === dir);
  if (!found) throw new Error(`spec ${dir} não listada; listadas: ${models.map((m) => m.specDirName).join(", ")}`);
  return found;
}

function doneOverTotal(m: SpecModel): [number, number] {
  return [m.tasks.filter((t) => t.status === "done").length, m.tasks.length];
}

describe("paridade do agregador vendorizado com as fixtures da extensão", () => {
  let root: string;
  let models: SpecModel[];

  before(async () => {
    root = makeRoot("orca-parity-", FIXTURE_NAMES.map((n) => [n, n] as const));
    models = await build(root);
  });

  after(() => {
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  it("lista exatamente as fixtures que têm spec.md", () => {
    // malformed-task-status só tem tasks.md: o agregador só lista diretórios com spec.md
    // (aggregate.ts: findFiles `specs/*/spec.md`), então ela fica de fora, ver o teste dedicado.
    expect(models.map((m) => m.specDirName).sort()).to.deep.equal(["bom-crlf", "canonical", "missing-status", "with-clarifications"]);
    // ext: ids vêm do cabeçalho (`Spec ID`) porque o nome do diretório não tem prefixo numérico
    // (aggregate.spec.ts "sorts results by specId descending"; bom-crlf 0100 em parser/spec.spec.ts).
    // Comparado ORDENADO de propósito: a ordem alfabética dos diretórios aqui coincide com a
    // decrescente por id, então esta asserção não prova a ordenação; quem prova é o teste abaixo.
    expect(models.map((m) => m.specId).sort()).to.deep.equal(["0098", "0099", "0099", "0100"]);
  });

  it("ordena por specId decrescente, mesmo quando a ordem alfabética dos diretórios é a inversa", async () => {
    // ext: aggregate.spec.ts "sorts results by specId descending (most recent first)".
    // O NodeFileSystem.findFiles devolve em ordem alfabética; os nomes abaixo (sem prefixo
    // numérico, que mudaria o id via SPEC_ID_FROM_DIR) fazem a ordem alfabética ser 0098, 0099,
    // 0100: o inverso do esperado. Sem o sort do agregador, ou com sort ascendente, falha.
    const dir = makeRoot("orca-parity-order-", [
      ["with-clarifications", "a-with-clarifications"],
      ["canonical", "b-canonical"],
      ["bom-crlf", "c-bom-crlf"],
    ]);
    try {
      const sorted = await build(dir);
      expect(sorted.map((m) => m.specDirName).sort()).to.deep.equal(["a-with-clarifications", "b-canonical", "c-bom-crlf"]);
      expect(sorted.map((m) => m.specId)).to.deep.equal(["0100", "0099", "0098"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("canonical: cabeçalho, tasks 1/4 e estado do pipeline", () => {
    const m = byDir(models, "canonical");
    // ext: parser/spec.spec.ts "extracts title, branch, language, specId, and status from the canonical fixture"
    expect(m.title).to.equal("Canonical fixture");
    expect(m.branch).to.equal("feature/canonical");
    expect(m.language).to.equal("en");
    expect(m.specId).to.equal("0099");
    expect(m.status).to.equal("approved");
    expect(m.parseError).to.equal(undefined);
    // ext: parser/tasks.spec.ts "returns 4 tasks T001-T004 from the canonical fixture ..."
    expect(m.tasks.map((t) => t.id)).to.deep.equal(["T001", "T002", "T003", "T004"]);
    expect(m.tasks.map((t) => t.status)).to.deep.equal(["done", "in_progress", "blocked", "pending"]);
    expect(doneOverTotal(m)).to.deep.equal([1, 4]);
    expect(m.hasTasks).to.equal(true);
    expect(m.tasksPath).to.equal(path.join(root, "specs", "canonical", "tasks.md"));
    // fixture: não há plan.md no diretório (só o link no cabeçalho do tasks.md), logo hasPlan=false;
    // pela tabela de decisão de pipelineState.spec.ts ("spec only → spec") o estado é "spec".
    // (A extensão não afirma isso sobre esta fixture; o tasksPath e hasTasks também são fixture:.)
    expect(m.hasPlan).to.equal(false);
    expect(m.pipelineState).to.equal("spec");
    expect(m.clarifications).to.deep.equal([]);
  });

  it("canonical com plan.md: uma task in_progress dá 'implementing'", async () => {
    // ext (regra): pipelineState.spec.ts "spec + plan + tasks, anyTaskInProgress → implementing".
    // sintético: o plan.md é criado aqui; a fixture canonical não o tem.
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), "orca-parity-plan-"));
    try {
      fs.cpSync(path.join(FIXTURES, "canonical"), path.join(copy, "specs", "canonical"), { recursive: true });
      fs.writeFileSync(path.join(copy, "specs", "canonical", "plan.md"), "# plan\n");
      const [m] = await buildSpecModels(new NodeFileSystem(), [{ name: "ws", fsPath: copy }], "specs");
      expect(m.hasPlan).to.equal(true);
      expect(m.pipelineState).to.equal("implementing");
      expect(doneOverTotal(m)).to.deep.equal([1, 4]);
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });

  it("with-clarifications: 4 clarificações em ordem de leitura, sem tasks nem plano", () => {
    const m = byDir(models, "with-clarifications");
    // ext: parser/clarifications.spec.ts "returns 4 entries from the with-clarifications fixture"
    expect(m.clarifications).to.have.lengthOf(4);
    // ext: parser/clarifications.spec.ts "returns entries in source order with the expected ids"
    expect(m.clarifications.map((c) => c.id)).to.deep.equal(["cl-1", "cl-3", "cl-1", "cl-2"]);
    // ext: parser/clarifications.spec.ts "trims each question ..."
    expect(m.clarifications.map((c) => c.question)).to.deep.equal([
      "which thing exactly?",
      "should we also record IP address?",
      "is the retry count configurable?",
      "what about backoff?",
    ]);
    // ext: o marcador legado sem id é ignorado (parser/clarifications.spec.ts "ignores legacy
    // markers without a cl-N id"): por isso são 4 e não 5.
    // fixture: o cabeçalho desta fixture (`Spec ID` `0098` entre crases, `Status: Draft`) não é
    // afirmado na extensão; só a regra de tirar crases o é (parser/spec.spec.ts "strips
    // surrounding backticks", com dados inline).
    expect(m.specId).to.equal("0098");
    expect(m.status).to.equal("draft");
    expect(m.parseError).to.equal(undefined);
    // fixture: só spec.md no diretório; estado pela tabela de pipelineState.spec.ts "spec only → spec".
    expect(m.hasPlan).to.equal(false);
    expect(m.hasTasks).to.equal(false);
    expect(m.tasks).to.deep.equal([]);
    expect(m.tasksPath).to.equal(undefined);
    expect(m.pipelineState).to.equal("spec");
  });

  it("missing-status: status 'unknown' com parseError do cabeçalho ausente", () => {
    const m = byDir(models, "missing-status");
    // ext: parser/spec.spec.ts "returns status: unknown with a Missing **Status:** header parseError ..."
    expect(m.status).to.equal("unknown");
    expect(m.parseError).to.equal("Missing **Status:** header");
    // ext: aggregate.spec.ts "propagates parseError and surfaces status 'unknown' when Status header is missing"
    expect(m.parseError).to.be.a("string").and.match(/Status/);
    // fixture: o resto do cabeçalho continua lido (título e Spec ID da fixture, que repete a
    // canonical sem a linha Status); a extensão só afirma status/parseError desta fixture.
    expect(m.title).to.equal("Canonical fixture");
    expect(m.specId).to.equal("0099");
    // fixture: só spec.md, logo "spec".
    expect(m.pipelineState).to.equal("spec");
  });

  it("bom-crlf: BOM e CRLF no disco não sujam o cabeçalho", () => {
    const m = byDir(models, "bom-crlf");
    // ext: parser/spec.spec.ts "parses the bom-crlf fixture end-to-end (BOM + CRLF on disk)"
    expect(m.title).to.equal("BOM CRLF fixture");
    expect(m.title).to.not.match(/\uFEFF/);
    expect(m.branch).to.equal("feature/bom-crlf");
    expect(m.language).to.equal("en");
    expect(m.specId).to.equal("0100");
    expect(m.status).to.equal("approved");
    expect(m.parseError).to.equal(undefined);
    expect(m.clarifications).to.deep.equal([]);
  });

  describe("malformed-task-status", () => {
    // A fixture só tem tasks.md (sem spec.md): na extensão ela é lida direto pelo parseTasks
    // (parser/tasks.spec.ts), nunca pelo agregador, que só enumera `specs/*/spec.md`. Criar um
    // spec.md na fixture mudaria a fixture compartilhada, então a paridade aqui é de duas
    // partes: (1) o agregador honestamente NÃO a lista; (2) o parseTasks vendorizado, sobre o
    // mesmo tasks.md copiado pelo NodeFileSystem, dá o que a extensão afirma.
    it("não é listada pelo agregador, porque não tem spec.md", () => {
      expect(fs.existsSync(path.join(root, "specs", "malformed-task-status", "tasks.md"))).to.equal(true);
      expect(fs.existsSync(path.join(root, "specs", "malformed-task-status", "spec.md"))).to.equal(false);
      expect(models.some((m) => m.specDirName === "malformed-task-status")).to.equal(false);
    });

    it("pelo agregador, com spec.md sintético: 'unknown' não conta como done", async () => {
      // sintético: o spec.md abaixo é copiado da fixture canonical SÓ neste tmp (a fixture de
      // origem fica intacta) para que o agregador enumere o diretório. Os tasks.md são os da
      // fixture; o que se afirma é fixture:/derivado, não algo que a extensão teste via agregador.
      const dir = makeRoot("orca-parity-malformed-", [["malformed-task-status", "malformed"]]);
      try {
        fs.copyFileSync(path.join(FIXTURES, "canonical", "spec.md"), path.join(dir, "specs", "malformed", "spec.md"));
        const [m] = await build(dir);
        expect(m.specDirName).to.equal("malformed");
        expect(m.hasTasks).to.equal(true);
        expect(m.tasks.map((t) => t.status)).to.deep.equal(["done", "unknown", "pending"]);
        expect(doneOverTotal(m)).to.deep.equal([1, 3]);
        expect(m.pipelineState).to.equal("spec");
        // sintético: com um plan.md o estado sai de "spec".
        fs.writeFileSync(path.join(dir, "specs", "malformed", "plan.md"), "# plan\n");
        const [withPlan] = await build(dir);
        expect(withPlan.pipelineState).to.equal("spec → plan → tasks");
        // sintético: só `done` + `unknown` (sem `pending`). Se 'unknown' contasse como done, o
        // agregador diria "complete"; o esperado é que continue em "spec → plan → tasks".
        fs.writeFileSync(
          path.join(dir, "specs", "malformed", "tasks.md"),
          "### T001 — A\n\n- **Status:** done\n\n### T002 — B\n\n- **Status:** Bogus\n",
        );
        const [onlyDoneUnknown] = await build(dir);
        expect(onlyDoneUnknown.tasks.map((t) => t.status)).to.deep.equal(["done", "unknown"]);
        expect(onlyDoneUnknown.pipelineState).to.equal("spec → plan → tasks");
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it("parseTasks isola o status inválido na task ofensora, sem lançar", async () => {
      const text = await new NodeFileSystem().readFileText(path.join(root, "specs", "malformed-task-status", "tasks.md"));
      let tasks;
      try {
        tasks = parseTasks(text);
      } catch (err) {
        expect.fail(`parseTasks lançou diante de Status inválido: ${(err as Error).message}`);
      }
      // ext: parser/tasks.spec.ts "isolates an unknown status to the offending task without throwing
      // (malformed-task-status fixture)"
      expect(tasks).to.have.lengthOf(3);
      expect(tasks.map((t) => t.id)).to.deep.equal(["T001", "T002", "T003"]);
      expect(tasks.map((t) => t.status)).to.deep.equal(["done", "unknown", "pending"]);
      expect(tasks.filter((t) => t.status === "done")).to.have.lengthOf(1);
    });
  });
});
