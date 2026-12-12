// Specs panel (T027): a worktree -> spec -> artifact tree, drawn by Orca's own `Tree`.
// No build step: Orca transpiles this file when the panel loads, and only `orca` and relative files
// may be imported. Read-only: the panel asks the worker (`specs.list`, `artifact.open`) and writes
// nothing; it sends ids, never a path. Everything it can show comes from `panelModel.ts` (pure,
// unit-tested); this file only keeps state in atoms and wires Orca's handlers to that model.
// Live refresh (`specs.changed`, heartbeat) and the full open-error handling arrive in T028.
import { atom, plugin, read, set, Button, Callout, EmptyState, Stack, Tree } from 'orca'
import {
  INITIAL_UI,
  UNAVAILABLE_MESSAGE,
  buildActions,
  pressNode,
  screenOf,
  settle,
  shownExpanded,
  toggleNode,
  viewState,
  type NodeTarget,
  type PanelUi
} from './panelModel'
import { ARTIFACT_OPEN, SPECS_LIST } from './protocol'
import type { ArtifactOpenRequest, ArtifactOpenResponse, SpecsListResponse } from './protocol'

// The worker contract, typed for `plugin.request` (types only: erased when Orca transpiles).
declare module 'orca' {
  interface PluginRequests {
    'specs.list': { output: SpecsListResponse }
    'artifact.open': { input: ArtifactOpenRequest; output: ArtifactOpenResponse }
  }
}

// Panel state. Keyed (memory) atoms survive a hot reload; none is persisted: a tab switch starts
// over from `specs.list`, which is the contract (the open keys are lost with the run, by design).
const snapshot = atom<SpecsListResponse | null>('snapshot', null)
const loadFailed = atom<boolean>('loadFailed', false)
const ui = atom<PanelUi>('ui', INITIAL_UI)
/** Reason of the last open that failed (`missing`, `host`, `invalid`, `unknown`), or null. */
const openError = atom<string | null>('openError', null)

async function load(): Promise<void> {
  try {
    set(snapshot, await plugin.request(SPECS_LIST))
    set(loadFailed, false)
  } catch {
    // The reason is not shown: a host error message is not ours to display (Art. VI).
    set(loadFailed, true)
  }
}

/** Node key -> target for the current snapshot; empty when there is none or it cannot be read. */
function targetsOf(): ReadonlyMap<string, NodeTarget> {
  const current = read(snapshot)
  try {
    return current ? buildActions(current) : new Map()
  } catch {
    return new Map()
  }
}

/** Stores `next` after `settle` dropped what the cap left no room to open (a no-op when unchanged). */
function commit(next: PanelUi): void {
  const current = read(snapshot)
  const settled = current ? settle(current, next) : next
  if (settled !== read(ui)) set(ui, settled)
}

function onToggle(change: { key: string; expanded: boolean }): void {
  commit(toggleNode(read(ui), targetsOf(), change))
}

async function onAction({ key }: { key: string }): Promise<void> {
  const pressed = pressNode(read(ui), targetsOf(), key)
  commit(pressed.ui)
  if (!pressed.open) return
  set(openError, null)
  try {
    const response = await plugin.request(ARTIFACT_OPEN, pressed.open)
    set(openError, response.opened ? null : response.reason)
  } catch {
    // The request itself failed (rejected, timed out, malformed answer): a reason of its own.
    set(openError, 'unknown')
  }
}

/** Asks for the list as soon as the panel runs; a tab switch ends the run and the next one asks again. */
export function setup(): void {
  void load()
}

export default function Panel() {
  const current = read(snapshot)
  if (current === null) {
    if (!read(loadFailed)) return <EmptyState title="Loading specs…" />
    return (
      <EmptyState title={UNAVAILABLE_MESSAGE}>
        <Button variant="outline" onPress={() => void load()}>
          Retry
        </Button>
      </EmptyState>
    )
  }

  const open = read(ui)
  const screen = screenOf(viewState(current, read(openError), new Set(open.specs)))
  return (
    <Stack gap="sm">
      {screen.alerts.map((alert) => (
        <Callout key={alert.text} tone={alert.tone}>
          {alert.text}
        </Callout>
      ))}
      {screen.message === undefined ? null : <EmptyState title={screen.message} />}
      {screen.tree === undefined ? null : (
        <Tree
          label="Specs"
          items={screen.tree.items}
          expanded={shownExpanded(open, screen.tree)}
          onToggle={onToggle}
          onAction={onAction}
        />
      )}
    </Stack>
  )
}
