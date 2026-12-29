import { expect } from "chai";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import type { TaskRow } from "../../src/protocol";
import { NodeFileSystem } from "../../src/specs/nodeFileSystem";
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

/** `count` valid canonical tasks (`T0001`...), one heading and one status bullet each. */
function manyTasks(count: number): string {
  const parts: string[] = [];
  for (let i = 1; i <= count; i++) {
    parts.push(`### T${String(i).padStart(4, "0")} — Task number ${i}\n\n- **Status:** pending\n\n`);
  }
  return parts.join("");
}

/** Best (smallest) wall time in ms of `runs` calls of `fn`, after one warm-up call. */
async function bestOf(runs: number, fn: () => Promise<unknown>): Promise<number> {
  await fn();
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    await fn();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

describe("buildWorktreeSnapshot: tasks.md hostil (tempo e tamanho)", () => {
  const BIG_TITLE = "x".repeat(4000); // heading line is ~4012 units, under MAX_INTERPRETED_LINE (4096)
  const HUGE_LINE = `### T9002 — ${"y".repeat(1024 * 1024)}\n\n- **Status:** pending\n`; // 1 MB, ignored
  const BIG_TASK = `### T9001 — ${BIG_TITLE}\n\n- **Status:** in_progress\n\n`;

  /** 4998 ordinary tasks + the 4000-unit one + the 1 MB-line one = 5000 declared, 4999 parse. */
  function hostileTasksText(): string {
    return manyTasks(4998) + BIG_TASK + HUGE_LINE;
  }

  it("5000 tasks, uma de 4000 unidades e uma linha de 1 MB: menos de 100 ms, titulo cortado em 200, a de 1 MB some", async () => {
    const files = {
      "/wt/specs/0001-big/spec.md": specText("Big"),
      "/wt/specs/0001-big/tasks.md": hostileTasksText(),
    };
    const fake = fakeFs(files);
    const best = await bestOf(3, () => buildWorktreeSnapshot(fake, WT));
    expect(best, `best of 3 took ${best.toFixed(1)} ms`).to.be.lessThan(100);

    const { rows, tasks } = await buildWorktreeSnapshot(fake, WT);
    const got = tasks.get("0001-big") ?? [];
    expect(got).to.have.length(4999);
    const big = got.find((t) => t.id === "T9001");
    expect(big, "the 4000-unit task is listed").to.not.equal(undefined);
    expect(big?.id).to.equal("T9001");
    expect(big?.status).to.equal("in_progress");
    expect(big?.title).to.have.length(MAX_TITLE_CHARS);
    expect(big?.title.endsWith("…")).to.equal(true);
    expect(got.some((t) => t.id === "T9002"), "the 1 MB line is ignored").to.equal(false);
    expect(got[0]).to.deep.equal({ id: "T0001", title: "Task number 1", status: "pending" });
    expect(rows).to.have.length(1);
    expect(rows[0].tasksTotal).to.equal(got.length);
    expect(rows[0].tasksDone).to.equal(0);
    expect(rows[0]).to.not.have.property("tasks");
  });

  describe("com NodeFileSystem real num diretorio temporario", () => {
    let root: string;
    const real = new NodeFileSystem();

    before(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "orca-hostile-tasks-"));
    });

    after(() => {
      if (root) fs.rmSync(root, { recursive: true, force: true });
    });

    function writeSpec(dir: string, tasksText: string): void {
      const specDir = path.join(root, "specs", dir);
      fs.mkdirSync(specDir, { recursive: true });
      fs.writeFileSync(path.join(specDir, "spec.md"), specText("Big"));
      fs.writeFileSync(path.join(specDir, "tasks.md"), tasksText);
    }

    it("tasks.md acima de 512 KiB: nao lanca, a spec fica listada sem tasks e com leitura recusada, sem caminho", async () => {
      writeSpec("0001-big", manyTasks(5000) + "z".repeat(600 * 1024));
      expect(fs.statSync(path.join(root, "specs", "0001-big", "tasks.md")).size).to.be.greaterThan(512 * 1024);

      const failures: string[] = [];
      const snapshot = await buildWorktreeSnapshot(real, { name: "main", fsPath: root }, (c) => failures.push(c));
      expect(snapshot.rows.map((r) => r.specDirName)).to.deep.equal(["0001-big"]);
      expect(snapshot.tasks.has("0001-big")).to.equal(false);
      expect(snapshot.tasks.size).to.equal(0);

      const row = snapshot.rows[0];
      expect(row.status).to.equal("unknown");
      expect(row.tasksTotal).to.equal(0);
      expect(row.hasTasks).to.equal(true);
      expect(row.parseError).to.be.a("string").and.to.match(/tasks\.md/);

      // Art. VI: no absolute path, no temp dir, no file content in any field we send.
      const wire = JSON.stringify(snapshot.rows) + JSON.stringify([...snapshot.tasks]) + JSON.stringify(failures);
      expect(wire).to.not.include(root);
      expect(wire).to.not.include(os.tmpdir());
      expect(wire).to.not.include("zzzz");
      expect(wire).to.not.include("Task number");
    });

    it("5000 tasks abaixo de 512 KiB lidas do disco real: menos de 250 ms (100 ms de CPU + folga de E/S)", async () => {
      // The 100 ms ceiling of the spec is for the worker's CPU time (the fake FS case above);
      // this one adds real file reads (lstat, open, read), so the ceiling here has I/O slack.
      writeSpec("0002-real", manyTasks(5000) + BIG_TASK);
      const size = fs.statSync(path.join(root, "specs", "0002-real", "tasks.md")).size;
      expect(size).to.be.lessThan(512 * 1024);

      const only = { name: "main", fsPath: root };
      const best = await bestOf(3, () => buildWorktreeSnapshot(real, only));
      expect(best, `best of 3 took ${best.toFixed(1)} ms`).to.be.lessThan(250);

      const { rows, tasks } = await buildWorktreeSnapshot(real, only);
      const row = rows.find((r) => r.specDirName === "0002-real");
      expect(row?.parseError).to.equal(undefined);
      expect(row?.tasksTotal).to.equal(5001);
      expect(tasks.get("0002-real")).to.have.length(5001);
    });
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
