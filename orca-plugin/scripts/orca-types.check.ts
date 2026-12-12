// Compile-time checks against Orca's real typings: the worker's default export fits `Activate`, the
// view model's tree is assignable to the Orca `Tree` items (`icon` must be an `IconName`, etc.), and
// the panel's pieces fit what Orca expects of them: the `Tree` props the panel passes, the panel
// module's `setup` and default export, and the worker contract behind `plugin.request`.
// Not part of the normal typecheck: it needs the typings from `orca plugin types .`
// (generated into the git-ignored `.orca/`). Run through `tsconfig.orca.json`, or let
// test/unit/orcaTypes.spec.ts do it when `.orca/types` exists.
import type { OrcaNode, PanelSetup, PluginPanelEvents, PluginRequestInput, PluginRequestOptions, PluginRequestOutput, TreeItem, TreeProps } from "orca";
import type { Activate } from "orca/worker";
import { INITIAL_UI, buildActions, buildTree, pressNode, screenOf, shownExpanded, toggleNode, viewState } from "../src/panelModel";
import { REQUEST_TIMEOUT_MS } from "../src/panelSync";
import type { SpecsChangedEvent, SpecsListResponse } from "../src/protocol";
import Panel, { setup } from "../src/panel";
import activate from "../src/worker";

export const checked: Activate = activate;

const snapshot: SpecsListResponse = { epoch: "check", rev: 0, groups: [], truncated: false };
export const items: readonly TreeItem[] = buildTree(snapshot).items;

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
export const listOutput: PluginRequestOutput<"specs.list"> = snapshot;
export const screen = screenOf(viewState(snapshot, undefined));

// What the worker posts is what the panel listens for, and the panel's time limit is a valid option.
export const changed: PluginPanelEvents["specs.changed"] = { rev: 1 } satisfies SpecsChangedEvent;
export const requestOptions: PluginRequestOptions = { timeoutMs: REQUEST_TIMEOUT_MS };
