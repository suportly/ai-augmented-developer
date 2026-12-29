import { expect } from "chai";
import type { SpecRow, SpecsListResponse, WorktreeGroup } from "../../src/protocol";
import type { Scope, ScopeWorktree } from "../../src/specs/scope";
import { buildWorktreeSnapshot, capResponse, markCurrent } from "../../src/specs/snapshot";
import type { FileSystem } from "../../src/vendor/io/filesystem";

function row(dir: string, branch?: string, extra: Partial<SpecRow> = {}): SpecRow {
  const r: SpecRow = {
    specDirName: dir,
    specId: dir.slice(0, 4),
    title: dir,
    status: "approved",
    pipelineState: "spec",
    tasksDone: 0,
    tasksTotal: 0,
    openClarifications: 0,
    hasPlan: false,
    hasTasks: false,
    ...extra,
  };
  if (branch !== undefined) r.branch = branch;
  return r;
}

function group(id: string, branch: string, specs: SpecRow[], current = false): WorktreeGroup {
  return { workspaceId: id, name: id, branch, current, remote: false, specs };
}

function wt(id: string, branch: string | undefined, current = false): ScopeWorktree {
  const w: ScopeWorktree = { id, name: id, path: `/p/${id}`, remote: false, current };
  if (branch !== undefined) w.branch = branch;
  return w;
}

function scopeOf(focusId: string | undefined, ...worktrees: ScopeWorktree[]): Scope {
  const s: Scope = { worktrees, truncated: false };
  if (focusId !== undefined) {
    s.focusId = focusId;
    s.projectId = "proj";
  }
  return s;
}

const currents = (g: WorktreeGroup): string[] =>
  g.specs.filter((s) => s.current === true).map((s) => s.specDirName);

describe("markCurrent", () => {
  it("marca a spec cuja branch coincide e o grupo do worktree em foco", () => {
    const groups = [
      group("a", "feature/x", [row("0002-b", "feature/y"), row("0001-a", "feature/x")]),
      group("b", "main", [row("0003-c", "main")]),
    ];
    const out = markCurrent(groups, scopeOf("a", wt("a", "feature/x", true), wt("b", "main")));
    expect(out.map((g) => g.current)).to.deep.equal([true, false]);
    expect(currents(out[0])).to.deep.equal(["0001-a"]);
    expect(currents(out[1])).to.deep.equal([]);
  });

  it("nenhuma spec marcada quando nenhuma branch coincide; o grupo em foco segue marcado", () => {
    const groups = [group("a", "feature/x", [row("0001-a", "feature/z")])];
    const out = markCurrent(groups, scopeOf("a", wt("a", "feature/x", true)));
    expect(out[0].current).to.equal(true);
    expect(currents(out[0])).to.deep.equal([]);
  });

  it("spec sem branch declarada nunca e marcada", () => {
    const groups = [group("a", "feature/x", [row("0001-a")])];
    const out = markCurrent(groups, scopeOf("a", wt("a", "feature/x", true)));
    expect(currents(out[0])).to.deep.equal([]);
  });

  it("ignora o prefixo refs/heads/ nos dois lados", () => {
    const g1 = [group("a", "feature/x", [row("0001-a", "refs/heads/feature/x")])];
    expect(currents(markCurrent(g1, scopeOf("a", wt("a", "feature/x", true)))[0])).to.deep.equal([
      "0001-a",
    ]);
    const g2 = [group("a", "feature/x", [row("0001-a", "feature/x")])];
    expect(
      currents(markCurrent(g2, scopeOf("a", wt("a", "refs/heads/feature/x", true)))[0]),
    ).to.deep.equal(["0001-a"]);
    const g3 = [group("a", "feature/x", [row("0001-a", "refs/heads/feature/x")])];
    expect(
      currents(markCurrent(g3, scopeOf("a", wt("a", "refs/heads/feature/x", true)))[0]),
    ).to.deep.equal(["0001-a"]);
  });

  it("comparacao exata: case-sensitive, sem prefixo parcial e sem trim", () => {
    const sc = scopeOf("a", wt("a", "feature/x", true));
    for (const other of ["Feature/x", "feature/x-2", "feature/", " feature/x", "feature/x ", "heads/feature/x"]) {
      const out = markCurrent([group("a", "feature/x", [row("0001-a", other)])], sc);
      expect(currents(out[0]), other).to.deep.equal([]);
    }
  });

  it("so remove o prefixo uma vez e no inicio", () => {
    const sc = scopeOf("a", wt("a", "refs/heads/refs/heads/x", true));
    const out = markCurrent([group("a", "", [row("0001-a", "x"), row("0002-b", "refs/heads/x")])], sc);
    expect(currents(out[0])).to.deep.equal([]);
  });

  it("branch vazia ou ausente do worktree nunca casa", () => {
    const noBranch = markCurrent(
      [group("a", "", [row("0001-a", ""), row("0002-b", "refs/heads/")])],
      scopeOf("a", wt("a", undefined, true)),
    );
    expect(currents(noBranch[0])).to.deep.equal([]);
    const empty = markCurrent(
      [group("a", "", [row("0001-a", ""), row("0002-b", "refs/heads/")])],
      scopeOf("a", wt("a", "", true)),
    );
    expect(currents(empty[0])).to.deep.equal([]);
    const prefixOnly = markCurrent(
      [group("a", "", [row("0001-a", ""), row("0002-b", "refs/heads/")])],
      scopeOf("a", wt("a", "refs/heads/", true)),
    );
    expect(currents(prefixOnly[0])).to.deep.equal([]);
  });

  it("specs de outros worktrees nunca ficam current, mesmo com a mesma branch", () => {
    const groups = [
      group("a", "feature/x", [row("0001-a", "feature/x")]),
      group("b", "feature/x", [row("0001-a", "feature/x")]),
    ];
    const out = markCurrent(groups, scopeOf("a", wt("a", "feature/x", true), wt("b", "feature/x")));
    expect(currents(out[0])).to.deep.equal(["0001-a"]);
    expect(currents(out[1])).to.deep.equal([]);
    expect(out[1].current).to.equal(false);
  });

  it("duas specs com a mesma branch no worktree em foco: AMBAS ficam current (decisao: nao ha desempate)", () => {
    // Decision: `current` marks every spec whose Branch: equals the focused branch. Two specs
    // declaring the same branch are both highlighted; picking one would be arbitrary.
    const out = markCurrent(
      [group("a", "feature/x", [row("0002-b", "feature/x"), row("0001-a", "refs/heads/feature/x")])],
      scopeOf("a", wt("a", "feature/x", true)),
    );
    expect(currents(out[0])).to.deep.equal(["0002-b", "0001-a"]);
  });

  it("sem foco no escopo: nenhum grupo nem spec marcados, inclusive marcas antigas da entrada", () => {
    const groups = [group("a", "feature/x", [row("0001-a", "feature/x", { current: true })], true)];
    const out = markCurrent(groups, scopeOf(undefined));
    expect(out[0].current).to.equal(false);
    expect(currents(out[0])).to.deep.equal([]);
  });

  it("foco que nao tem grupo correspondente: nada marcado, sem lancar", () => {
    const out = markCurrent(
      [group("a", "feature/x", [row("0001-a", "feature/x")])],
      scopeOf("zzz", wt("zzz", "feature/x", true)),
    );
    expect(out[0].current).to.equal(false);
    expect(currents(out[0])).to.deep.equal([]);
  });

  it("e pura: nao muta grupos nem linhas da entrada nem o escopo, e devolve copias", () => {
    const groups = [
      group("a", "feature/x", [row("0001-a", "feature/x")]),
      group("b", "main", [row("0002-b", "main")]),
    ];
    const scope = scopeOf("a", wt("a", "feature/x", true), wt("b", "main"));
    const before = JSON.stringify({ groups, scope });
    const out = markCurrent(groups, scope);
    expect(JSON.stringify({ groups, scope })).to.equal(before);
    expect(out).to.not.equal(groups);
    expect(out[0]).to.not.equal(groups[0]);
    expect(out[0].specs[0]).to.not.equal(groups[0].specs[0]);
    expect(out[1].specs[0]).to.not.equal(groups[1].specs[0]);
    expect(out[0].specs[0].current).to.equal(true);
    expect(groups[0].specs[0].current).to.equal(undefined);
  });

  it("nao carrega 'current: false' nas linhas nao marcadas (DTO enxuto)", () => {
    const out = markCurrent(
      [group("a", "feature/x", [row("0001-a", "feature/y")])],
      scopeOf("a", wt("a", "feature/x", true)),
    );
    expect("current" in out[0].specs[0]).to.equal(false);
  });
});

describe("capResponse", () => {
  const bytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v), "utf8");

  function response(groups: WorktreeGroup[]): SpecsListResponse {
    return { epoch: "test-run", rev: 1, groups, truncated: false };
  }

  it("devolve a resposta intacta quando cabe no teto", () => {
    const r = response([group("a", "main", [row("0001-a", "x")])]);
    const out = capResponse(r, 10_000);
    expect(out).to.deep.equal(r);
    expect(out.truncated).to.equal(false);
  });

  it("remove linhas do fim ate caber e marca truncated: true; nao muta a entrada", () => {
    const groups = [
      group("a", "main", Array.from({ length: 20 }, (_, i) => row(`00${i + 10}-a`, "x"))),
      group("b", "main", Array.from({ length: 20 }, (_, i) => row(`01${i + 10}-b`, "x"))),
    ];
    const r = response(groups);
    const full = bytes(r);
    const before = JSON.stringify(r);
    const limit = Math.floor(full / 2);
    const out = capResponse(r, limit);
    expect(JSON.stringify(r)).to.equal(before);
    expect(out.truncated).to.equal(true);
    expect(bytes(out)).to.be.at.most(limit);
    // keeps a prefix: group a first, rows from the end of the last group were dropped
    const kept = out.groups.flatMap((g) => g.specs.map((s) => s.specDirName));
    const all = groups.flatMap((g) => g.specs.map((s) => s.specDirName));
    expect(kept).to.deep.equal(all.slice(0, kept.length));
    expect(kept.length).to.be.greaterThan(0);
    expect(kept.length).to.be.lessThan(all.length);
    // maximal: one more row would not fit
    expect(out.groups.map((g) => g.workspaceId)).to.deep.equal(["a", "b"]);
    const plusOne = capResponse(r, bytes(out) + 1);
    expect(plusOne.groups.flatMap((g) => g.specs).length).to.be.at.least(kept.length);
  });

  it("maxBytes exatamente igual ao tamanho serializado: devolve a resposta sem truncar", () => {
    const r = response([group("a", "main", [row("0001-a", "x"), row("0002-b", "x")])]);
    const out = capResponse(r, bytes(r));
    expect(out).to.deep.equal(r);
    expect(out.truncated).to.equal(false);
  });

  it("excesso de 1 byte: nunca devolve todas as linhas com truncated: true", () => {
    // `false` is 5 bytes and `true` is 4, so with the flag set all rows would still fit when the
    // unflagged response exceeds the cap by exactly one byte. `truncated: true` must mean a cut.
    const r = response([group("a", "main", [row("0001-a", "x"), row("0002-b", "x")])]);
    const out = capResponse(r, bytes(r) - 1);
    expect(out.truncated).to.equal(true);
    expect(bytes(out)).to.be.at.most(bytes(r) - 1);
    expect(out.groups[0].specs.map((s) => s.specDirName)).to.deep.equal(["0001-a"]);
  });

  it("conta bytes serializados, nao caracteres: caracteres de controle viram 6 bytes no JSON", () => {
    const evil = "\u0001".repeat(200);
    const rows = Array.from({ length: 50 }, (_, i) =>
      row(`${String(i).padStart(4, "0")}-x`, evil, { title: evil, parseError: evil }),
    );
    const r = response([group("a", "main", rows)]);
    const limit = 20 * 1024;
    // control characters serialize as \u0001 (6 bytes each): the row cost far exceeds the raw text
    expect(JSON.stringify(r).length).to.be.greaterThan(limit);
    const out = capResponse(r, limit);
    expect(out.truncated).to.equal(true);
    expect(Buffer.byteLength(JSON.stringify(out), "utf8")).to.be.at.most(limit);
    expect(out.groups[0].specs.length).to.be.greaterThan(0);
    expect(out.groups[0].specs.length).to.be.lessThan(50);
  });

  it("conta bytes UTF-8 multibyte", () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      row(`${String(i).padStart(4, "0")}-x`, "x", { title: "é".repeat(100) }),
    );
    const r = response([group("a", "main", rows)]);
    const limit = Math.floor(bytes(r) * 0.6);
    const out = capResponse(r, limit);
    expect(bytes(out)).to.be.at.most(limit);
    expect(out.truncated).to.equal(true);
  });

  it("mantem truncated: true se ja vinha true, mesmo sem cortar", () => {
    const r: SpecsListResponse = { epoch: "test-run", rev: 3, groups: [], truncated: true };
    expect(capResponse(r, 10_000).truncated).to.equal(true);
  });

  it("teto menor que o minimo: devolve sem linhas e truncated: true, sem lancar", () => {
    const r = response([group("a", "main", [row("0001-a", "x")])]);
    const out = capResponse(r, 5);
    expect(out.truncated).to.equal(true);
    expect(out.groups.flatMap((g) => g.specs)).to.deep.equal([]);
  });
});

describe("buildWorktreeSnapshot: robustez herdada da T011", () => {
  const WT = { name: "main", fsPath: "/wt" };

  function specText(title: string): string {
    return `# Feature specification: ${title}\n\n**Status:** Approved\n**Branch:** feature/x\n`;
  }

  it("fallback por diretorio ignora diretorios que comecam por _ (ex.: _product)", async () => {
    const probed: string[] = [];
    const fake: FileSystem = {
      async findFiles(_folder, pattern) {
        probed.push(pattern);
        if (pattern === "specs/*/spec.md") throw Object.assign(new Error("boom"), { code: "EACCES" });
        if (pattern === "specs/*") return ["/wt/specs/_product", "/wt/specs/0012-x"];
        if (pattern === "specs/_product/spec.md") {
          throw Object.assign(new Error("denied"), { code: "EACCES" });
        }
        if (pattern === "specs/0012-x/spec.md") return ["/wt/specs/0012-x/spec.md"];
        return [];
      },
      async readFileText(p) {
        if (p.includes("_product")) throw Object.assign(new Error("denied"), { code: "EACCES" });
        return specText("X");
      },
      async exists() {
        return false;
      },
    };
    const { rows } = await buildWorktreeSnapshot(fake, WT);
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0012-x"]);
    expect(probed).to.not.include("specs/_product/spec.md");
  });

  it("fallback por diretorio mantem 0099-foo_bar (tem _ mas nao comeca por _)", async () => {
    const fake: FileSystem = {
      async findFiles(_folder, pattern) {
        if (pattern === "specs/*/spec.md") throw Object.assign(new Error("boom"), { code: "EACCES" });
        if (pattern === "specs/*") return ["/wt/specs/0099-foo_bar"];
        if (pattern === "specs/0099-foo_bar/spec.md") return ["/wt/specs/0099-foo_bar/spec.md"];
        return [];
      },
      async readFileText() {
        return specText("Foo");
      },
      async exists() {
        return false;
      },
    };
    const { rows } = await buildWorktreeSnapshot(fake, WT);
    expect(rows.map((r) => r.specDirName)).to.deep.equal(["0099-foo_bar"]);
  });

  it("errorCode com getter hostil em err.code nao faz o snapshot rejeitar", async () => {
    const hostile = new Error("x");
    Object.defineProperty(hostile, "code", {
      get() {
        throw new Error("getter hostil");
      },
    });
    const fake: FileSystem = {
      async findFiles() {
        return ["/wt/specs/0012-x/spec.md"];
      },
      async readFileText() {
        throw hostile;
      },
      async exists() {
        throw hostile;
      },
    };
    const { rows } = await buildWorktreeSnapshot(fake, WT);
    expect(rows).to.have.length(1);
    expect(rows[0].status).to.equal("unknown");
    expect(rows[0].parseError).to.equal("Could not read spec.md");
  });

  it("errorCode com getter hostil tambem no fallback por diretorio", async () => {
    const hostile = new Error("x");
    Object.defineProperty(hostile, "code", {
      get() {
        throw new Error("getter hostil");
      },
    });
    const fake: FileSystem = {
      async findFiles(_folder, pattern) {
        if (pattern === "specs/*/spec.md") throw hostile;
        if (pattern === "specs/*") return ["/wt/specs/0012-x"];
        throw hostile;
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

  (process.platform === "win32" ? it.skip : it)(
    "fallback: diretorio POSIX com barra invertida (x\\..\\y) nao duplica a spec y",
    async () => {
      const weird = "/wt/specs/x\\..\\y";
      const files: Record<string, string> = {
        "/wt/specs/y/spec.md": specText("Y"),
        [`${weird}/spec.md`]: specText("W"),
      };
      const fake: FileSystem = {
        async findFiles(_folder, pattern) {
          if (pattern === "specs/*/spec.md") throw Object.assign(new Error("b"), { code: "EACCES" });
          if (pattern === "specs/*") return [weird, "/wt/specs/y"];
          if (pattern === "specs/y/spec.md") return ["/wt/specs/y/spec.md"];
          if (pattern === "specs/x\\..\\y/spec.md") return [`${weird}/spec.md`];
          return [];
        },
        async readFileText(p) {
          return files[p];
        },
        async exists() {
          return false;
        },
      };
      const { rows } = await buildWorktreeSnapshot(fake, WT);
      expect(rows.map((r) => r.specDirName).sort()).to.deep.equal(["x\\..\\y", "y"]);
      expect(rows.filter((r) => r.specDirName === "y")).to.have.length(1);
    },
  );
});
