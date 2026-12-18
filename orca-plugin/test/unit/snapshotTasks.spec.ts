import { expect } from "chai";
import * as fs from "node:fs";
import * as path from "node:path";
import type { TaskRow } from "../../src/protocol";
import { MAX_TITLE_CHARS, buildWorktreeSnapshot, tasksSig, toTaskRow } from "../../src/specs/snapshot";
import type { FileSystem } from "../../src/vendor/io/filesystem";
import type { Task } from "../../src/vendor/parser/types";

const FIXTURES = path.resolve(__dirname, "../../../vscode-extension/test/fixtures/specs");
const WT = { name: "main", fsPath: "/wt" };

function specText(title: string): string {
  return `# Feature specification: ${title}\n\n**Status:** Approved\n**Branch:** feature/x\n`;
}

function tasksFile(id: string, title: string, status = "pending"): string {
  return `### ${id} — ${title}\n\n- **Status:** ${status}\n`;
}

function fixture(name: string, file: string): string {
  return fs.readFileSync(path.join(FIXTURES, name, file), "utf8");
}

/** In-memory worktree: the keys are paths below `/wt/specs`. */
function fakeFs(files: Record<string, string>): FileSystem {
  return {
    async findFiles(folder, pattern) {
      if (pattern !== "specs/*/spec.md") return [];
      return Object.keys(files)
        .filter((p) => p.startsWith(`${folder}/specs/`) && p.endsWith("/spec.md"))
        .sort();
    },
    async readFileText(p) {
      if (!(p in files)) throw Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
      return files[p];
    },
    async exists(p) {
      return p in files;
    },
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return { id: "T001", title: "Titulo", status: "pending", line: 1, ...overrides };
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("buildWorktreeSnapshot: tasks por spec (fixtures da extensao)", () => {
  it("devolve as tasks da fixture canonical na ordem do arquivo, com id, titulo e status", async () => {
    const { rows, tasks } = await buildWorktreeSnapshot(
      fakeFs({
        "/wt/specs/0001-canonical/spec.md": fixture("canonical", "spec.md"),
        "/wt/specs/0001-canonical/tasks.md": fixture("canonical", "tasks.md"),
      }),
      WT,
    );
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0001-canonical"]);
    expect(tasks.get("0001-canonical")).to.deep.equal([
      { id: "T001", title: "Scaffold parser module", status: "done" },
      { id: "T002", title: "Add status bullet recognition", status: "in_progress" },
      { id: "T003", title: "Wire parser into provider", status: "blocked" },
      { id: "T004", title: "Document parser API", status: "pending" },
    ]);
  });

  it("a task de status ilegivel sai unknown, nunca pending, e as vizinhas mantem o status", async () => {
    const { tasks } = await buildWorktreeSnapshot(
      fakeFs({
        "/wt/specs/0002-malformed/spec.md": specText("Malformed"),
        "/wt/specs/0002-malformed/tasks.md": fixture("malformed-task-status", "tasks.md"),
      }),
      WT,
    );
    const got = tasks.get("0002-malformed") ?? [];
    expect(got.map((t) => [t.id, t.status])).to.deep.equal([
      ["T001", "done"],
      ["T002", "unknown"],
      ["T003", "pending"],
    ]);
  });

  it("spec sem tasks.md nao tem entrada no mapa; a com tasks.md sem tasks tambem nao", async () => {
    const { rows, tasks } = await buildWorktreeSnapshot(
      fakeFs({
        "/wt/specs/0003-a/spec.md": specText("A"),
        "/wt/specs/0004-b/spec.md": specText("B"),
        "/wt/specs/0004-b/tasks.md": "# Tasks\n\nnada ainda\n",
        "/wt/specs/0005-c/spec.md": specText("C"),
        "/wt/specs/0005-c/tasks.md": tasksFile("T001", "Uma"),
      }),
      WT,
    );
    expect(rows).to.have.length(3);
    expect(tasks.has("0003-a")).to.equal(false);
    expect(tasks.has("0004-b")).to.equal(false);
    expect([...tasks.keys()]).to.deep.equal(["0005-c"]);
  });

  it("as tasks do mapa batem com o contador da linha (mesma leitura)", async () => {
    const { rows, tasks } = await buildWorktreeSnapshot(
      fakeFs({
        "/wt/specs/0001-canonical/spec.md": fixture("canonical", "spec.md"),
        "/wt/specs/0001-canonical/tasks.md": fixture("canonical", "tasks.md"),
      }),
      WT,
    );
    const got = tasks.get("0001-canonical") ?? [];
    expect(rows[0].tasksTotal).to.equal(got.length);
    expect(rows[0].tasksDone).to.equal(got.filter((t) => t.status === "done").length);
    expect(rows[0]).to.not.have.property("tasks");
  });

  it("id de 100 unidades sai com 32 e titulo de 500 sai com 200 pelo buildWorktreeSnapshot", async () => {
    const { tasks } = await buildWorktreeSnapshot(
      fakeFs({
        "/wt/specs/0006-big/spec.md": specText("Big"),
        "/wt/specs/0006-big/tasks.md": tasksFile(`T${"9".repeat(99)}`, "t".repeat(500)),
      }),
      WT,
    );
    const got = tasks.get("0006-big") ?? [];
    expect(got).to.have.length(1);
    expect(got[0].id).to.have.length(32);
    expect(got[0].title).to.have.length(MAX_TITLE_CHARS);
  });
});

describe("toTaskRow", () => {
  it("corta o id em 32 unidades e o titulo em 200, sem tocar no que cabe", () => {
    expect(toTaskRow(task())).to.deep.equal({ id: "T001", title: "Titulo", status: "pending" });
    const row = toTaskRow(task({ id: "I".repeat(100), title: "x".repeat(500) }));
    expect(row.id).to.equal("I".repeat(32));
    expect(row.title).to.have.length(200);
    expect(row.title.endsWith("…")).to.equal(true);
  });

  it("nao carrega a linha nem outro campo alem de id, titulo e status", () => {
    expect(Object.keys(toTaskRow(task({ line: 42 }))).sort()).to.deep.equal(["id", "status", "title"]);
  });

  it("nunca parte um par substituto no corte do id (par cruzando a posicao 32)", () => {
    const id = `${"a".repeat(31)}😀${"b".repeat(20)}`; // the pair is units 31 and 32
    const row = toTaskRow(task({ id }));
    expect(row.id).to.equal("a".repeat(31));
    expect(row.id).to.not.match(LONE_SURROGATE);
    expect(row.id.length).to.be.at.most(32);
  });

  it("um par que termina exatamente na unidade 32 fica inteiro", () => {
    const id = `${"a".repeat(30)}😀${"b".repeat(20)}`;
    const row = toTaskRow(task({ id }));
    expect(row.id).to.equal(`${"a".repeat(30)}😀`);
    expect(row.id).to.have.length(32);
  });

  it("nunca parte um par substituto no corte do titulo", () => {
    for (const pad of [196, 197, 198, 199, 200]) {
      const title = `${"a".repeat(pad)}😀${"b".repeat(50)}`;
      const row = toTaskRow(task({ title }));
      expect(row.title.length, `pad ${pad}`).to.be.at.most(MAX_TITLE_CHARS);
      expect(row.title, `pad ${pad}`).to.not.match(LONE_SURROGATE);
    }
  });
});

describe("tasksSig", () => {
  const base: TaskRow[] = [
    { id: "T001", title: "Um", status: "done" },
    { id: "T002", title: "Dois", status: "in_progress" },
  ];

  it("devolve hexadecimal e e igual quando nada muda (inclusive em outro array)", () => {
    expect(tasksSig(base)).to.match(/^[0-9a-f]+$/);
    expect(tasksSig(base)).to.equal(tasksSig(base.map((t) => ({ ...t }))));
  });

  it("muda quando so um status muda (o contador done/total ficaria igual)", () => {
    const changed = base.map((t) => (t.id === "T002" ? { ...t, status: "blocked" as const } : t));
    expect(tasksSig(changed)).to.not.equal(tasksSig(base));
  });

  it("muda com o titulo, com uma task nova no fim e com a ordem", () => {
    expect(tasksSig([base[0], { ...base[1], title: "Outro" }])).to.not.equal(tasksSig(base));
    expect(tasksSig([...base, { id: "T003", title: "Tres", status: "pending" }])).to.not.equal(
      tasksSig(base),
    );
    expect(tasksSig([base[1], base[0]])).to.not.equal(tasksSig(base));
  });

  it("separa os campos: ids e titulos que se emendam nao colidem", () => {
    const a: TaskRow[] = [{ id: "T1", title: "2x", status: "pending" }];
    const b: TaskRow[] = [{ id: "T12", title: "x", status: "pending" }];
    expect(tasksSig(a)).to.not.equal(tasksSig(b));
    // Only the separators tell these two apart: one task whose title carries the next task.
    const two: TaskRow[] = [
      { id: "T1", title: "x", status: "pending" },
      { id: "T2", title: "y", status: "pending" },
    ];
    const one: TaskRow[] = [{ id: "T1", title: "xT2pendingy", status: "pending" }];
    expect(tasksSig(two)).to.not.equal(tasksSig(one));
  });

  it("lista vazia tem assinatura estavel", () => {
    expect(tasksSig([])).to.equal(tasksSig([]));
    expect(tasksSig([])).to.not.equal(tasksSig(base));
  });
});
