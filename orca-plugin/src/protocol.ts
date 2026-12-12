// Worker <-> panel contract. Plain types only: no runtime imports, and no
// dependency on the generated `orca` typings (the binding to Orca's
// PluginRequests lives in the worker and the panel).
import type { PipelineState, SpecStatus } from "./vendor/parser/types";

/** Request and event names shared by worker and panel. */
export const SPECS_LIST = "specs.list";
export const ARTIFACT_OPEN = "artifact.open";
export const SPECS_CHANGED = "specs.changed";

/**
 * Lightweight spec summary. Orca caps responses at 1 MiB, so this carries
 * counts and flags only: no task list and no file paths.
 */
export interface SpecRow {
  specDirName: string;
  specId: string;
  title: string;
  status: SpecStatus;
  pipelineState: PipelineState;
  tasksDone: number;
  tasksTotal: number;
  openClarifications: number;
  hasPlan: boolean;
  hasTasks: boolean;
  /** Branch name from `**Branch:**` (not a path); used to highlight the current feature. */
  branch?: string;
  /** Parse failure reason; the row keeps `status: 'unknown'`. */
  parseError?: string;
  /**
   * True on the spec whose `branch` equals the branch of the worktree in focus (the current
   * feature). Absent otherwise: never sent as `false`.
   */
  current?: boolean;
}

export interface WorktreeGroup {
  workspaceId: string;
  /** Display label of the worktree. */
  name: string;
  branch: string;
  /** True when this is the worktree in focus. */
  current: boolean;
  remote: boolean;
  specs: SpecRow[];
}

export interface SpecsListResponse {
  /**
   * Identifies one run of the worker. `rev` restarts at 0 on every activation (a reload, or the
   * worker killed for being idle and started again by the next request), so a panel compares `rev`
   * only between responses of the same `epoch`; a different one is a new run, never "older".
   * Opaque (random, no content); only the worker sets it.
   */
  epoch: string;
  /** Revision counter within one `epoch`; bumps whenever the data may have changed. */
  rev: number;
  groups: WorktreeGroup[];
  /** True when the list was cut to fit the response limit. */
  truncated: boolean;
}

export type ArtifactKind = "spec" | "plan" | "tasks";

export interface ArtifactOpenRequest {
  workspaceId: string;
  specDirName: string;
  artifact: ArtifactKind;
}

export type ArtifactOpenResponse =
  | { opened: true }
  | { opened: false; reason: "missing" | "host" | "invalid" };

export interface SpecsChangedEvent {
  rev: number;
}
