import { expect } from "chai";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { NodeFileSystem } from "../../src/specs/nodeFileSystem";
import {
  MAX_BRANCH_CHARS,
  MAX_PARSE_ERROR_CHARS,
  MAX_TITLE_CHARS,
  buildWorktreeSnapshot,
  toSpecRow,
} from "../../src/specs/snapshot";
import type { FileSystem } from "../../src/vendor/io/filesystem";
import type { SpecModel } from "../../src/vendor/parser/types";

const WT = { name: "main", fsPath: "/wt" };
const SENTINEL = "SENTINEL-conteudo-secreto";

function specText(title: string, status = "Approved", branch = "feature/x"): string {
  return `# Feature specification: ${title}\n\n**Status:** ${status}\n**Branch:** ${branch}\n`;
}

function tasksText(done: number, pending: number): string {
  const blocks: string[] = [];
  let n = 1;
  for (let i = 0; i < done; i++, n++) {
    blocks.push(`### T${String(n).padStart(3, "0")} — feita\n\n- **Status:** done\n`);
  }
  for (let i = 0; i < pending; i++, n++) {
    blocks.push(`### T${String(n).padStart(3, "0")} — aberta\n\n- **Status:** pending\n`);
  }
  return blocks.join("\n");
}

/** Error carrying a path and sentinel content in its message, like NodeFileSystem's. */
function leaky(file: string, code?: string): Error {
  const err = new Error(`refusing to read ${file}: ${SENTINEL}`) as NodeJS.ErrnoException;
  if (code !== undefined) err.code = code;
  return err;
}

interface FakeOptions {
  files: Record<string, string>;
  /** Paths whose readFileText rejects with the given error. */
  readErrors?: Record<string, unknown>;
  /** Paths whose exists rejects with the given error. */
  existsErrors?: Record<string, unknown>;
  /** findFiles rejects for every pattern. */
  findError?: unknown;
}

function fakeFs(opts: FakeOptions): FileSystem {
  return {
    async findFiles(folder, pattern) {
      if (opts.findError !== undefined) throw opts.findError;
      if (pattern !== "specs/*/spec.md") return [];
      return Object.keys(opts.files)
        .filter((p) => p.startsWith(`${folder}/specs/`) && p.endsWith("/spec.md"))
        .sort();
    },
    async readFileText(p) {
      if (opts.readErrors && p in opts.readErrors) throw opts.readErrors[p];
      if (!(p in opts.files)) throw Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
      return opts.files[p];
    },
    async exists(p) {
      if (opts.existsErrors && p in opts.existsErrors) throw opts.existsErrors[p];
      return p in opts.files;
    },
  };
}

function baseModel(overrides: Partial<SpecModel> = {}): SpecModel {
  return {
    workspaceFolderName: "repo",
    workspaceFolderUri: "/abs/repo",
    specDirName: "0037-x",
    specId: "0037",
    title: "T",
    branch: "feature/x",
    language: "en",
    status: "approved",
    hasSpec: true,
    hasPlan: false,
    hasTasks: false,
    tasks: [],
    clarifications: [],
    pipelineState: "spec",
    specPath: "/abs/repo/specs/0037-x/spec.md",
    tasksPath: undefined,
    ...overrides,
  };
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("buildWorktreeSnapshot (fake FileSystem)", () => {
  it("lista 0013-y antes de 0012-x (id decrescente) com as linhas ja mapeadas", async () => {
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({
        files: {
          "/wt/specs/0012-x/spec.md": specText("X"),
          "/wt/specs/0013-y/spec.md": specText("Y"),
          "/wt/specs/0013-y/plan.md": "# plan",
          "/wt/specs/0013-y/tasks.md": tasksText(1, 2),
        },
      }),
      WT,
    );
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0013-y", "0012-x"]);
    expect(rows[0]).to.include({
      specId: "0013",
      title: "Y",
      status: "approved",
      hasPlan: true,
      hasTasks: true,
      tasksDone: 1,
      tasksTotal: 3,
    });
    expect(rows[1]).to.include({ title: "X", hasPlan: false, hasTasks: false });
  });

  it("worktree sem nenhum spec.md devolve [] sem lancar", async () => {
    const { rows } = await buildWorktreeSnapshot(fakeFs({ files: {} }), WT);
    expect(rows).to.deep.equal([]);
  });

  it("findFiles lancando devolve [] sem lancar", async () => {
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({ files: {}, findError: leaky("/wt/specs", "EACCES") }),
      WT,
    );
    expect(rows).to.deep.equal([]);
  });

  it("falha ao ler um spec.md: essa spec fica unknown com o motivo e as demais seguem", async () => {
    const bad = "/wt/specs/0013-y/spec.md";
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({
        files: {
          "/wt/specs/0012-x/spec.md": specText("X"),
          [bad]: specText("Y"),
          "/wt/specs/0011-w/spec.md": specText("W", "Draft"),
        },
        readErrors: { [bad]: leaky(bad, "EACCES") },
      }),
      WT,
    );
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0013-y", "0012-x", "0011-w"]);
    expect(rows[0].status).to.equal("unknown");
    expect(rows[0].parseError).to.equal("Could not read spec.md (EACCES)");
    expect(rows[1]).to.include({ status: "approved", title: "X" });
    expect(rows[1].parseError).to.equal(undefined);
    expect(rows[2]).to.include({ status: "draft", title: "W" });
  });

  it("falha ao ler tasks.md: a spec continua listada, unknown, com o motivo", async () => {
    const tasks = "/wt/specs/0013-y/tasks.md";
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({
        files: {
          "/wt/specs/0012-x/spec.md": specText("X"),
          "/wt/specs/0013-y/spec.md": specText("Y"),
          [tasks]: tasksText(1, 1),
        },
        readErrors: { [tasks]: leaky(tasks) },
      }),
      WT,
    );
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0013-y", "0012-x"]);
    expect(rows[0]).to.include({ title: "Y", status: "unknown", hasTasks: true });
    expect(rows[0].parseError).to.equal("Could not read tasks.md");
    expect(rows[1].status).to.equal("approved");
  });

  it("falha em exists (plan.md): a spec continua listada, unknown, com o motivo", async () => {
    const plan = "/wt/specs/0013-y/plan.md";
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({
        files: { "/wt/specs/0013-y/spec.md": specText("Y") },
        existsErrors: { [plan]: leaky(plan, "EIO") },
      }),
      WT,
    );
    expect(rows).to.have.length(1);
    expect(rows[0].status).to.equal("unknown");
    expect(rows[0].parseError).to.equal("Could not check plan.md (EIO)");
  });

  it("o motivo nao vaza caminho nem conteudo do erro (Art. VI)", async () => {
    const bad = "/wt/specs/0013-y/spec.md";
    const cases: unknown[] = [
      leaky(bad, "EACCES"),
      leaky(bad),
      leaky(bad, `/etc/passwd ${SENTINEL}`), // code that is not an errno token
      `${bad} ${SENTINEL}`, // non-Error rejection
    ];
    for (const failure of cases) {
      const { rows } = await buildWorktreeSnapshot(
        fakeFs({
          files: { [bad]: specText("Y") },
          readErrors: { [bad]: failure },
        }),
        WT,
      );
      const json = JSON.stringify(rows);
      expect(rows[0].status).to.equal("unknown");
      expect(rows[0].parseError).to.match(/^Could not read spec\.md( \([A-Z0-9_]+\))?$/);
      expect(json).to.not.contain("/wt");
      expect(json).to.not.contain("passwd");
      expect(json).to.not.contain(SENTINEL);
    }
  });

  it("fallback por diretorio: um diretorio ilegivel no findFiles vira linha unknown, as demais seguem", async () => {
    const denied = "/wt/specs/0013-y";
    const files: Record<string, string> = {
      "/wt/specs/0012-x/spec.md": specText("X"),
      "/wt/specs/0014-z/spec.md": specText("Z"),
    };
    const unreadable = (p: string): Error => leaky(p, "EACCES");
    const fake: FileSystem = {
      async findFiles(_folder, pattern) {
        if (pattern === "specs/*/spec.md") throw unreadable(`${denied}/spec.md`);
        if (pattern === "specs/*") return [denied, "/wt/specs/0012-x", "/wt/specs/0014-z"];
        if (pattern === "specs/0013-y/spec.md") throw unreadable(`${denied}/spec.md`);
        if (pattern === "specs/0012-x/spec.md") return ["/wt/specs/0012-x/spec.md"];
        if (pattern === "specs/0014-z/spec.md") return ["/wt/specs/0014-z/spec.md"];
        return [];
      },
      async readFileText(p) {
        if (p.startsWith(denied)) throw unreadable(p);
        return files[p];
      },
      async exists(p) {
        return p in files;
      },
    };
    const { rows } = await buildWorktreeSnapshot(fake, WT);
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0014-z", "0013-y", "0012-x"]);
    expect(rows[1].status).to.equal("unknown");
    expect(rows[1].parseError).to.equal("Could not read spec.md (EACCES)");
    expect(rows[0].status).to.equal("approved");
    expect(rows[2].status).to.equal("approved");
    expect(JSON.stringify(rows)).to.not.contain(SENTINEL);
  });

  it("fallback: listar specs/ tambem falhando devolve []", async () => {
    const fake: FileSystem = {
      async findFiles() {
        throw leaky("/wt/specs", "EACCES");
      },
      async readFileText() {
        return "";
      },
      async exists() {
        return false;
      },
    };
    expect((await buildWorktreeSnapshot(fake, WT)).rows).to.deep.equal([]);
  });

  it("title de 1 MB e branch de 4000 caracteres no spec.md: o row serializado fica pequeno", async () => {
    const huge = "A".repeat(1024 * 1024);
    // A key line over 4 KiB is not read by the parser (see the next test); this one is just under.
    const longBranch = `feature/${"b".repeat(4000)}`;
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({
        files: { "/wt/specs/0013-y/spec.md": specText(huge, "Approved", longBranch) },
      }),
      WT,
    );
    expect(rows[0].title.length).to.be.at.most(MAX_TITLE_CHARS);
    expect(rows[0].branch!.length).to.be.at.most(MAX_BRANCH_CHARS);
    expect(JSON.stringify(rows).length).to.be.lessThan(2000);
  });

  it("linha de chave com mais de 4 KiB no spec.md: nao e lida, e o resto da spec segue", async () => {
    const { rows } = await buildWorktreeSnapshot(
      fakeFs({
        files: { "/wt/specs/0013-y/spec.md": specText("Y", "Approved", `feature/${"b".repeat(5000)}`) },
      }),
      WT,
    );
    expect(rows[0].title).to.equal("Y");
    expect(rows[0].status).to.equal("approved");
    expect(rows[0].branch).to.equal(undefined);
  });
});

describe("toSpecRow truncation", () => {
  it("nao altera textos dentro do limite (inclusive exatamente no limite)", () => {
    const row = toSpecRow(
      baseModel({
        title: "t".repeat(MAX_TITLE_CHARS),
        branch: "b".repeat(MAX_BRANCH_CHARS),
        parseError: "e".repeat(MAX_PARSE_ERROR_CHARS),
      }),
    );
    expect(row.title).to.equal("t".repeat(MAX_TITLE_CHARS));
    expect(row.branch).to.equal("b".repeat(MAX_BRANCH_CHARS));
    expect(row.parseError).to.equal("e".repeat(MAX_PARSE_ERROR_CHARS));
  });

  it("trunca title, branch e parseError de 1 MB com reticencias e respeita os tetos", () => {
    const huge = "x".repeat(1024 * 1024);
    const row = toSpecRow(baseModel({ title: huge, branch: huge, parseError: huge }));
    expect(row.title).to.have.length(MAX_TITLE_CHARS);
    expect(row.title.endsWith("…")).to.equal(true);
    expect(row.branch).to.have.length(MAX_BRANCH_CHARS);
    expect(row.branch!.endsWith("…")).to.equal(true);
    expect(row.parseError).to.have.length(MAX_PARSE_ERROR_CHARS);
    expect(row.parseError!.endsWith("…")).to.equal(true);
    expect(JSON.stringify(row).length).to.be.lessThan(1000);
  });

  it("nao corta no meio de um par substituto UTF-16", () => {
    for (const unit of ["😀", "a😀", "ab😀"]) {
      const row = toSpecRow(baseModel({ title: unit.repeat(500), parseError: unit.repeat(500) }));
      for (const s of [row.title, row.parseError!]) {
        expect(LONE_SURROGATE.test(s), `lone surrogate em ${JSON.stringify(unit)}`).to.equal(false);
        expect(Buffer.from(s, "utf8").toString("utf8")).to.equal(s);
        expect(s.endsWith("…")).to.equal(true);
      }
      expect(row.title.length).to.be.at.most(MAX_TITLE_CHARS);
      expect(row.parseError!.length).to.be.at.most(MAX_PARSE_ERROR_CHARS);
    }
  });
});

describe("buildWorktreeSnapshot (NodeFileSystem real)", () => {
  let root: string | undefined;

  afterEach(() => {
    if (root === undefined) return;
    const dir = root;
    root = undefined;
    try {
      fs.chmodSync(path.join(dir, "specs", "0013-denied"), 0o755);
    } catch {
      /* may not exist */
    }
    try {
      fs.chmodSync(path.join(dir, "specs", "0012-unreadable", "spec.md"), 0o644);
    } catch {
      /* may not exist */
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function populate(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-snap-"));
    root = dir;
    const w = (rel: string, text: string): void => {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    };
    w("specs/0015-good/spec.md", specText("Good"));
    w("specs/0015-good/tasks.md", tasksText(1, 1));
    w("specs/0014-symlink/real.md", specText("Linked"));
    fs.symlinkSync("real.md", path.join(dir, "specs/0014-symlink/spec.md"));
    w("specs/0012-unreadable/spec.md", specText("Unreadable"));
    w("specs/0011-bigtasks/spec.md", specText("BigTasks"));
    fs.writeFileSync(path.join(dir, "specs/0011-bigtasks/tasks.md"), Buffer.alloc(512 * 1024 + 1, 0x20));
    w("specs/0010-last/spec.md", specText("Last", "Draft"));
    return dir;
  }

  it("isola spec.md ilegivel e tasks.md > 512 KiB, ignora symlink; as demais seguem listadas", async function () {
    const dir = populate();
    fs.chmodSync(path.join(dir, "specs/0012-unreadable/spec.md"), 0o000);
    let readable = true;
    try {
      fs.readFileSync(path.join(dir, "specs/0012-unreadable/spec.md"));
    } catch {
      readable = false;
    }
    if (readable) this.skip(); // root or a filesystem that ignores chmod

    const { rows } = await buildWorktreeSnapshot(new NodeFileSystem(), { name: "main", fsPath: dir });
    expect(rows.map((r) => r.specDirName)).to.deep.equal([
      "0015-good",
      "0012-unreadable",
      "0011-bigtasks",
      "0010-last",
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.specDirName, r]));
    expect(by["0015-good"]).to.include({ status: "approved", tasksDone: 1, tasksTotal: 2 });
    expect(by["0015-good"].parseError).to.equal(undefined);
    // A symlinked spec.md is never listed by NodeFileSystem.findFiles (it does not follow
    // symlinks), so that spec is absent rather than unknown; it must not break the others.
    expect(by["0014-symlink"]).to.equal(undefined);
    expect(by["0012-unreadable"].status).to.equal("unknown");
    expect(by["0012-unreadable"].parseError).to.equal("Could not read spec.md (EACCES)");
    expect(by["0011-bigtasks"]).to.include({ status: "unknown", title: "BigTasks" });
    expect(by["0011-bigtasks"].parseError).to.equal("Could not read tasks.md");
    expect(by["0010-last"]).to.include({ status: "draft" });
    // Art. VI: nothing absolute leaks into the wire rows.
    expect(JSON.stringify(rows)).to.not.contain(dir);
  });

  it("diretorio de spec sem permissao (findFiles lanca): vira linha unknown, as demais seguem", async function () {
    const dir = populate();
    fs.mkdirSync(path.join(dir, "specs/0013-denied"));
    fs.writeFileSync(path.join(dir, "specs/0013-denied/spec.md"), specText("Denied"));
    fs.chmodSync(path.join(dir, "specs/0013-denied"), 0o000);
    let listable = true;
    try {
      fs.lstatSync(path.join(dir, "specs/0013-denied/spec.md"));
    } catch {
      listable = false;
    }
    if (listable) this.skip();

    const { rows } = await buildWorktreeSnapshot(new NodeFileSystem(), { name: "main", fsPath: dir });
    const by = Object.fromEntries(rows.map((r) => [r.specDirName, r]));
    expect(Object.keys(by)).to.include.members(["0015-good", "0013-denied", "0010-last"]);
    expect(by["0013-denied"].status).to.equal("unknown");
    expect(by["0013-denied"].parseError).to.equal("Could not read spec.md (EACCES)");
    expect(by["0015-good"].status).to.equal("approved");
    expect(JSON.stringify(rows)).to.not.contain(dir);
  });

  it("worktree sem specs/ devolve []", async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "orca-snap-"));
    const { rows } = await buildWorktreeSnapshot(new NodeFileSystem(), { name: "main", fsPath: root });
    expect(rows).to.deep.equal([]);
  });
});
