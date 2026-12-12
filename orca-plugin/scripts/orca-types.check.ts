// Compile-time check that the worker's default export fits the real `Activate` contract.
// Not part of the normal typecheck: it needs the typings from `orca plugin types .`
// (generated into the git-ignored `.orca/`). Run through `tsconfig.orca.json`, or let
// test/unit/orcaTypes.spec.ts do it when `.orca/types` exists.
import type { Activate } from "orca/worker";
import activate from "../src/worker";

export const checked: Activate = activate;
