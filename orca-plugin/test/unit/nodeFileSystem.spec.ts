import { expect } from "chai";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { NodeFileSystem } from "../../src/specs/nodeFileSystem";
import { buildSpecModels } from "../../src/vendor/model/aggregate";

const FIXTURES = path.resolve(__dirname, "../../../vscode-extension/test/fixtures/specs");

const MAX_FILE_BYTES = 5 * 1024 * 1024;

async function rejection(promise: Promise<unknown>): Promise<Error | undefined> {
  try {
    await promise;
  } catch (e) {
    return e as Error;
  }
  return undefined;
}

describe("NodeFileSystem", () => {
  let root: string;
  let specsDir: string;
  const nfs = new NodeFileSystem();

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "orca-nfs-"));
    specsDir = path.join(root, "specs");
    fs.cpSync(FIXTURES, specsDir, { recursive: true });
  });

  afterEach(() => {
    fs.chmodSync(root, 0o755);
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe("findFiles", () => {
    it("devolve os caminhos absolutos dos spec.md ordenados", async () => {
      const found = await nfs.findFiles(root, "specs/*/spec.md");
      expect(found).to.deep.equal([
        path.join(specsDir, "bom-crlf", "spec.md"),
        path.join(specsDir, "canonical", "spec.md"),
        path.join(specsDir, "missing-status", "spec.md"),
        path.join(specsDir, "with-clarifications", "spec.md"),
      ]);
    });

    it("ignora diretorios sem spec.md", async () => {
      const found = await nfs.findFiles(root, "specs/*/spec.md");
      expect(found).to.not.include(path.join(specsDir, "malformed-task-status", "spec.md"));
    });

    it("devolve vazio quando specs nao existe", async () => {
      fs.rmSync(specsDir, { recursive: true });
      expect(await nfs.findFiles(root, "specs/*/spec.md")).to.deep.equal([]);
    });

    it("devolve vazio quando a pasta raiz nao existe", async () => {
      expect(await nfs.findFiles(path.join(root, "nope"), "specs/*/spec.md")).to.deep.equal([]);
    });

    it("rejeita padrao com ponto-ponto", async () => {
      let err: unknown;
      try {
        await nfs.findFiles(root, "../specs/*/spec.md");
      } catch (e) {
        err = e;
      }
      expect(err).to.be.instanceOf(TypeError);
    });

    it("rejeita padrao absoluto", async () => {
      let err: unknown;
      try {
        await nfs.findFiles(root, "/etc/*/spec.md");
      } catch (e) {
        err = e;
      }
      expect(err).to.be.instanceOf(TypeError);
    });

    it("rejeita curingas alem de um asterisco por segmento", async () => {
      for (const pattern of ["specs/**/spec.md", "specs/*-x/spec.md", "specs/?/spec.md"]) {
        let err: unknown;
        try {
          await nfs.findFiles(root, pattern);
        } catch (e) {
          err = e;
        }
        expect(err, pattern).to.be.instanceOf(TypeError);
      }
    });

    it("nao segue symlink de diretorio nem de arquivo", async function () {
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), "orca-nfs-out-"));
      try {
        fs.mkdirSync(path.join(outside, "evil"));
        fs.writeFileSync(path.join(outside, "evil", "spec.md"), "# evil\n");
        fs.writeFileSync(path.join(outside, "file.md"), "# file\n");
        try {
          fs.symlinkSync(path.join(outside, "evil"), path.join(specsDir, "linked-dir"));
          fs.mkdirSync(path.join(specsDir, "linked-file"));
          fs.symlinkSync(
            path.join(outside, "file.md"),
            path.join(specsDir, "linked-file", "spec.md"),
          );
        } catch {
          this.skip();
        }
        const found = await nfs.findFiles(root, "specs/*/spec.md");
        expect(found.some((p) => p.includes("linked-"))).to.equal(false);
        expect(found).to.have.length(4);
      } finally {
        fs.rmSync(outside, { recursive: true, force: true });
      }
    });
  });

  describe("findFiles (arquivo regular no ultimo segmento literal)", () => {
    it("nao devolve diretorio chamado spec.md", async () => {
      fs.mkdirSync(path.join(specsDir, "dir-spec", "spec.md"), { recursive: true });
      const found = await nfs.findFiles(root, "specs/*/spec.md");
      expect(found).to.not.include(path.join(specsDir, "dir-spec", "spec.md"));
      expect(found).to.have.length(4);
    });

    it("devolve vazio quando specs e um symlink", async function () {
      const real = path.join(root, "real-specs");
      fs.renameSync(specsDir, real);
      try {
        fs.symlinkSync(real, specsDir);
      } catch {
        this.skip();
      }
      expect(await nfs.findFiles(root, "specs/*/spec.md")).to.deep.equal([]);
    });

    it("funciona quando a raiz e um symlink", async function () {
      const link = path.join(os.tmpdir(), `orca-nfs-link-${process.pid}-${Date.now()}`);
      try {
        fs.symlinkSync(root, link);
      } catch {
        this.skip();
      }
      try {
        const found = await nfs.findFiles(link, "specs/*/spec.md");
        expect(found).to.have.length(4);
        expect(await nfs.exists(found[0])).to.equal(true);
        expect(await nfs.readFileText(found[0])).to.be.a("string");
      } finally {
        fs.rmSync(link, { force: true });
      }
    });
  });

  describe("readFileText", () => {
    it("le o fixture bom-crlf sem o BOM", async () => {
      const text = await nfs.readFileText(path.join(specsDir, "bom-crlf", "spec.md"));
      expect(text.charCodeAt(0)).to.not.equal(0xfeff);
      expect(text.startsWith("# ")).to.equal(true);
      expect(text).to.include("\r\n");
    });

    it("le texto utf-8 comum", async () => {
      const text = await nfs.readFileText(path.join(specsDir, "canonical", "spec.md"));
      expect(text).to.equal(fs.readFileSync(path.join(specsDir, "canonical", "spec.md"), "utf8"));
    });

    it("propaga erro quando o arquivo nao existe", async () => {
      let err: NodeJS.ErrnoException | undefined;
      try {
        await nfs.readFileText(path.join(specsDir, "nope.md"));
      } catch (e) {
        err = e as NodeJS.ErrnoException;
      }
      expect(err?.code).to.equal("ENOENT");
    });
  });

  describe("readFileText (somente arquivo regular, ate o teto)", () => {
    it("lanca para symlink sem expor o conteudo", async function () {
      const outside = path.join(root, "outside.md");
      fs.writeFileSync(outside, "SEGREDO\n");
      const link = path.join(specsDir, "canonical", "link.md");
      try {
        fs.symlinkSync(outside, link);
      } catch {
        this.skip();
      }
      const err = await rejection(nfs.readFileText(link));
      expect(err).to.be.instanceOf(Error);
      expect(err?.message).to.not.include("SEGREDO");
    });

    it("lanca para diretorio", async () => {
      const err = await rejection(nfs.readFileText(path.join(specsDir, "canonical")));
      expect(err).to.be.instanceOf(Error);
    });

    it("lanca para arquivo maior que o teto de 5 MiB", async () => {
      const big = path.join(specsDir, "canonical", "big.md");
      fs.writeFileSync(big, "");
      fs.truncateSync(big, MAX_FILE_BYTES + 1);
      const err = await rejection(nfs.readFileText(big));
      expect(err).to.be.instanceOf(Error);
      expect(err?.message).to.match(/too large|exceeds|MiB/i);
    });

    it("le arquivo exatamente no teto", async () => {
      const edge = path.join(specsDir, "canonical", "edge.md");
      fs.writeFileSync(edge, "");
      fs.truncateSync(edge, MAX_FILE_BYTES);
      expect((await nfs.readFileText(edge)).length).to.equal(MAX_FILE_BYTES);
    });

    it("remove o BOM so no inicio e preserva CRLF", async () => {
      const f = path.join(specsDir, "canonical", "bom.md");
      fs.writeFileSync(f, "\uFEFFa\r\n\uFEFFb\r\n");
      expect(await nfs.readFileText(f)).to.equal("a\r\n\uFEFFb\r\n");
    });
  });

  describe("exists", () => {
    it("devolve true para arquivo presente", async () => {
      expect(await nfs.exists(path.join(specsDir, "canonical", "tasks.md"))).to.equal(true);
    });

    it("devolve false para arquivo ausente", async () => {
      expect(await nfs.exists(path.join(specsDir, "canonical", "plan.md"))).to.equal(false);
    });

    it("devolve false para symlink, mesmo apontando para arquivo regular", async function () {
      const link = path.join(specsDir, "canonical", "plan.md");
      try {
        fs.symlinkSync(path.join(specsDir, "canonical", "tasks.md"), link);
      } catch {
        this.skip();
      }
      expect(await nfs.exists(link)).to.equal(false);
    });

    it("devolve false para symlink pendente", async function () {
      const link = path.join(specsDir, "canonical", "plan.md");
      try {
        fs.symlinkSync(path.join(root, "nao-existe"), link);
      } catch {
        this.skip();
      }
      expect(await nfs.exists(link)).to.equal(false);
    });

    it("devolve false para diretorio", async () => {
      expect(await nfs.exists(path.join(specsDir, "canonical"))).to.equal(false);
    });

    it("devolve false para FIFO", async function () {
      const fifo = path.join(specsDir, "canonical", "plan.md");
      try {
        execFileSync("mkfifo", [fifo]);
      } catch {
        this.skip();
      }
      expect(await nfs.exists(fifo)).to.equal(false);
    });

    it("devolve false quando um segmento intermediario e arquivo (ENOTDIR)", async () => {
      const p = path.join(specsDir, "canonical", "tasks.md", "filho.md");
      expect(await nfs.exists(p)).to.equal(false);
    });

    it("propaga erro de permissao", async function () {
      if (typeof process.getuid === "function" && process.getuid() === 0) this.skip();
      fs.chmodSync(specsDir, 0o000);
      let err: NodeJS.ErrnoException | undefined;
      try {
        await nfs.exists(path.join(specsDir, "canonical", "tasks.md"));
      } catch (e) {
        err = e as NodeJS.ErrnoException;
      } finally {
        fs.chmodSync(specsDir, 0o755);
      }
      expect(err?.code).to.equal("EACCES");
    });
  });

  describe("fim a fim com buildSpecModels", () => {
    const build = () => buildSpecModels(nfs, [{ name: "w", fsPath: root }], "specs");

    it("tasks.md symlink para arquivo fora nao vaza conteudo", async function () {
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), "orca-nfs-out-"));
      try {
        const secret = path.join(outside, "secret.md");
        fs.writeFileSync(secret, "- [ ] T001 \u2014 SEGREDO\n");
        const tasks = path.join(specsDir, "missing-status", "tasks.md");
        try {
          fs.symlinkSync(secret, tasks);
        } catch {
          this.skip();
        }
        const models = await build();
        const model = models.find((m) => m.specDirName === "missing-status");
        expect(model?.hasTasks).to.equal(false);
        expect(JSON.stringify(models)).to.not.include("SEGREDO");
      } finally {
        fs.rmSync(outside, { recursive: true, force: true });
      }
    });

    it("plan.md symlink nao conta como plano", async function () {
      const target = path.join(specsDir, "canonical", "tasks.md");
      try {
        fs.symlinkSync(target, path.join(specsDir, "missing-status", "plan.md"));
      } catch {
        this.skip();
      }
      const model = (await build()).find((m) => m.specDirName === "missing-status");
      expect(model?.hasPlan).to.equal(false);
    });

    it("spec.md diretorio nao aborta a lista das demais specs", async () => {
      fs.mkdirSync(path.join(specsDir, "dir-spec", "spec.md"), { recursive: true });
      const models = await build();
      expect(models.map((m) => m.specDirName)).to.deep.equal([
        "bom-crlf",
        "canonical",
        "missing-status",
        "with-clarifications",
      ]);
    });
  });

  describe("superficie", () => {
    it("expoe apenas os tres metodos de leitura", () => {
      expect(Object.getOwnPropertyNames(NodeFileSystem.prototype).sort()).to.deep.equal(
        ["constructor", "exists", "findFiles", "readFileText"].sort(),
      );
    });
  });
});
