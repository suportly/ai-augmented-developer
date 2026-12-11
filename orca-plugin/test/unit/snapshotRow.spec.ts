import { expect } from "chai";
import { toSpecRow } from "../../src/specs/snapshot";
import type { SpecModel, Task, TaskStatus } from "../../src/vendor/parser/types";

function task(n: number, status: TaskStatus): Task {
  return { id: `T${String(n).padStart(3, "0")}`, title: `Task ${n}`, status, line: n * 10 };
}

function model(overrides: Partial<SpecModel> = {}): SpecModel {
  return {
    workspaceFolderName: "repo",
    workspaceFolderUri: "/abs/repo",
    specDirName: "0037-orca-spec-explorer",
    specId: "0037",
    title: "Orca spec explorer",
    branch: "feature/0037-orca-spec-explorer",
    language: "en",
    status: "approved",
    hasSpec: true,
    hasPlan: true,
    hasTasks: true,
    tasks: [],
    clarifications: [],
    pipelineState: "spec → plan → tasks",
    specPath: "/abs/repo/specs/0037-orca-spec-explorer/spec.md",
    tasksPath: "/abs/repo/specs/0037-orca-spec-explorer/tasks.md",
    ...overrides,
  };
}

describe("toSpecRow", () => {
  it("conta tasks concluidas e totais e preserva o estado implementing", () => {
    const row = toSpecRow(
      model({
        pipelineState: "implementing",
        tasks: [
          task(1, "done"),
          task(2, "done"),
          task(3, "done"),
          task(4, "in_progress"),
          task(5, "pending"),
        ],
      }),
    );
    expect(row.pipelineState).to.equal("implementing");
    expect(row.tasksDone).to.equal(3);
    expect(row.tasksTotal).to.equal(5);
  });

  it("conta clarificacoes abertas", () => {
    const row = toSpecRow(
      model({
        clarifications: [
          { id: "cl-1", question: "Q1?", line: 4 },
          { id: "cl-2", question: "Q2?", line: 9 },
        ],
      }),
    );
    expect(row.openClarifications).to.equal(2);
  });

  it("mantem status unknown e o motivo em parseError", () => {
    const row = toSpecRow(model({ status: "unknown", parseError: "missing Status header" }));
    expect(row.status).to.equal("unknown");
    expect(row.parseError).to.equal("missing Status header");
  });

  it("omite parseError quando nao ha erro", () => {
    const row = toSpecRow(model());
    expect(row).to.not.have.property("parseError");
  });

  it("copia identidade, flags e branch", () => {
    const row = toSpecRow(model({ hasPlan: false, hasTasks: false, pipelineState: "spec" }));
    expect(row).to.include({
      specDirName: "0037-orca-spec-explorer",
      specId: "0037",
      title: "Orca spec explorer",
      status: "approved",
      pipelineState: "spec",
      hasPlan: false,
      hasTasks: false,
      branch: "feature/0037-orca-spec-explorer",
    });
  });

  it("omite branch quando a spec nao declara uma", () => {
    const row = toSpecRow(model({ branch: undefined }));
    expect(row).to.not.have.property("branch");
  });

  it("nao carrega a lista de tasks nem caminhos de arquivo", () => {
    const row = toSpecRow(model({ tasks: [task(1, "done")] }));
    const keys = Object.keys(row);
    expect(keys).to.not.include.members(["tasks"]);
    expect(keys).to.not.include.members(["specPath"]);
    expect(keys).to.not.include.members(["tasksPath"]);
    expect(keys).to.not.include.members(["workspaceFolderUri"]);
    const json = JSON.stringify(row);
    expect(json).to.not.contain("/abs/repo");
    expect(json).to.not.contain("spec.md");
    expect(json).to.not.contain("tasks.md");
  });
});
