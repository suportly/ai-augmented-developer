// Compile-time checks against Orca's real typings: the worker's default export fits `Activate`, and
// the view model's tree is assignable to the Orca `Tree` items (`icon` must be an `IconName`, etc.).
// Not part of the normal typecheck: it needs the typings from `orca plugin types .`
// (generated into the git-ignored `.orca/`). Run through `tsconfig.orca.json`, or let
// test/unit/orcaTypes.spec.ts do it when `.orca/types` exists.
import type { TreeItem } from "orca";
import type { Activate } from "orca/worker";
import { buildTree } from "../src/panelModel";
import activate from "../src/worker";

export const checked: Activate = activate;

const snapshot = { rev: 0, groups: [], truncated: false };
export const items: readonly TreeItem[] = buildTree(snapshot).items;
