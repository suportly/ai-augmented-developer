// Compile-time checks against Orca's real typings: the worker's default export fits `Activate`, the
// view model's tree is assignable to the Orca `Tree` items (`icon` must be an `IconName`, etc.), and
// the panel's pieces fit what Orca expects of them: the `Tree` props the panel passes, the panel
// module's `setup` and default export, and the worker contract behind `plugin.request`.
// Not part of the normal typecheck: it needs the typings from `orca plugin types .`
// (generated into the git-ignored `.orca/`). Run through `tsconfig.orca.json`, or let
// test/unit/orcaTypes.spec.ts do it when `.orca/types` exists.
import type { JsonValue, OrcaNode, PanelSetup, PluginPanelEvents, PluginRequestInput, PluginRequestOptions, PluginRequestOutput, TreeItem, TreeProps } from "orca";
import type { Activate } from "orca/worker";
import { INITIAL_UI, buildActions, buildTree, pressNode, screenOf, shownExpanded, toggleNode, viewState } from "../src/panelModel";
import { REQUEST_TIMEOUT_MS } from "../src/panelSync";
import type { SpecsChangedEvent, SpecsListRequest, SpecsListResponse } from "../src/protocol";
import Panel, { setup } from "../src/panel";
import activate from "../src/worker";

export const checked: Activate = activate;

const snapshot: SpecsListResponse = { epoch: "check", rev: 0, groups: [], truncated: false };
export const items: readonly TreeItem[] = buildTree(snapshot).items;

// Task leaves (0039): a spec drawn open carries one leaf per task, each with a `TaskIcon`, and the whole
// tree still assigns to Orca's `TreeItem` (every icon must be a real `IconName`, the cut note is a disabled leaf).
const withTasks: SpecsListResponse = {
  ...snapshot,
  groups: [
    {
      workspaceId: "ws",
      name: "demo",
      branch: "main",
      current: true,
      remote: false,
      specs: [
        {
          specDirName: "0001-widget",
          specId: "0001",
          title: "Widget",
          status: "approved",
          pipelineState: "implementing",
          tasksDone: 1,
          tasksTotal: 6,
          openClarifications: 0,
          hasPlan: true,
          hasTasks: true,
          tasks: [
            { id: "T001", title: "First", status: "done" },
            { id: "T002", title: "Second", status: "in_progress" },
            { id: "T003", title: "Third", status: "blocked" },
            { id: "T004", title: "Fourth", status: "pending" },
            { id: "T005", title: "Fifth", status: "unknown" },
          ],
        },
      ],
    },
  ],
};
export const taskItems: readonly TreeItem[] = buildTree(withTasks, new Set(["ws/0001-widget"])).items;

// The module Orca mounts: a component as default export, an optional `setup`.
export const component: () => OrcaNode = Panel;
export const panelSetup: PanelSetup = setup;

// Everything the panel hands to the Tree, built the way `panel.tsx` builds it: the props must be
// assignable to Orca's `TreeProps`, and its handlers must accept what Orca calls them with.
const tree = buildTree(snapshot);
const targets = buildActions(snapshot);
export const treeProps: TreeProps = {
  label: "Specs",
  items: tree.items,
  expanded: shownExpanded(INITIAL_UI, tree),
  onToggle: (change) => void toggleNode(INITIAL_UI, targets, change),
  onAction: ({ key }) => void pressNode(INITIAL_UI, targets, key),
};

// The contract `plugin.request` is typed with (declared in panel.tsx): what a press sends and what
// the list answers with are the protocol's own types.
export const openInput: PluginRequestInput<"artifact.open"> | undefined = pressNode(INITIAL_UI, targets, "").open;
// What the panel sends to ask for the tasks of the specs it has open: the protocol's request is plain JSON,
// so it fits the `input` Orca takes. `panel.tsx` declares `specs.list` without an input today (T011 adds
// `input?: SpecsListRequest`), so `PluginRequestInput<"specs.list">` is `undefined` for now; T011 turns the
// last line into `= listRequest`.
export const listRequest: SpecsListRequest = { open: [{ workspaceId: "ws", specDirName: "0001-widget" }] };
export const listRequestJson: JsonValue = listRequest as JsonValue;
export const listInput: PluginRequestInput<"specs.list"> | undefined = undefined;
export const listOutput: PluginRequestOutput<"specs.list"> = snapshot;
export const screen = screenOf(viewState(snapshot, undefined));

// What the worker posts is what the panel listens for, and the panel's time limit is a valid option.
export const changed: PluginPanelEvents["specs.changed"] = { rev: 1 } satisfies SpecsChangedEvent;
export const requestOptions: PluginRequestOptions = { timeoutMs: REQUEST_TIMEOUT_MS };
