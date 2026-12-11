import type { SpecRow } from "../protocol";
import type { SpecModel } from "../vendor/parser/types";

/** Project a parsed spec into the lightweight wire row (no tasks, no paths). */
export function toSpecRow(model: SpecModel): SpecRow {
  const row: SpecRow = {
    specDirName: model.specDirName,
    specId: model.specId,
    title: model.title,
    status: model.status,
    pipelineState: model.pipelineState,
    tasksDone: model.tasks.filter((t) => t.status === "done").length,
    tasksTotal: model.tasks.length,
    openClarifications: model.clarifications.length,
    hasPlan: model.hasPlan,
    hasTasks: model.hasTasks,
  };
  if (model.branch !== undefined) row.branch = model.branch;
  if (model.parseError !== undefined) row.parseError = model.parseError;
  return row;
}
