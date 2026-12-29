// Specs panel (T027): a worktree -> spec -> artifact tree, drawn by Orca's own `Tree`.
// No build step: Orca transpiles this file when the panel loads, and only `orca` and relative files
// may be imported. Read-only: the panel asks the worker (`specs.list`, `artifact.open`) and writes
// nothing; it sends ids, never a path. Everything it can show comes from `panelModel.ts` (pure,
// unit-tested); this file only keeps state in atoms and wires Orca's handlers to that model.
// Live refresh (T028): `specs.changed` is only a hint (ADR-4), so every refresh is a `specs.list`; one
// runs at a time and one waits (`panelSync.ts`), and a minute-long heartbeat keeps Orca from killing
// the idle worker (it reaps one with no IPC for 300 s). Which answer is kept is `panelSync`'s rule:
// `rev` restarts at 0 whenever the worker restarts, so it is compared only within one `epoch`.
import { atom, plugin, read, set, Button, Callout, EmptyState, Stack, Tree } from 'orca'
import type { PanelContext } from 'orca'
import {
  INITIAL_UI,
  UNAVAILABLE_MESSAGE,
  buildActions,
  openSpecsOf,
  pressNode,
  sameSpecKeys,
  screenOf,
  settle,
  shownExpanded,
  toggleNode,
  viewState,
  type NodeTarget,
  type PanelUi
} from './panelModel'
import { HEARTBEAT_MS, REQUEST_TIMEOUT_MS, createSync, latest } from './panelSync'
import { timers } from './panelTimers'
import type { Latest, Sync } from './panelSync'
import { ARTIFACT_OPEN, SPECS_CHANGED, SPECS_LIST } from './protocol'
import type {
  ArtifactOpenRequest,
  ArtifactOpenResponse,
  SpecsChangedEvent,
  SpecsListRequest,
  SpecsListResponse
} from './protocol'

// The worker contract, typed for `plugin.request` (types only: erased when Orca transpiles).
declare module 'orca' {
  interface PluginRequests {
    // `input` is the specs whose tasks the panel wants (0039); `undefined` when none is open, as it always was.
    // Not `input?:` — Orca's `PluginRequestInput` only reads a key that is present; `| undefined` keeps the argument optional.
    'specs.list': { input: SpecsListRequest | undefined; output: SpecsListResponse }
    'artifact.open': { input: ArtifactOpenRequest; output: ArtifactOpenResponse }
  }
  // What the worker posts (`orca.panels.post`): a hint that the list may have changed.
  interface PluginPanelEvents {
    'specs.changed': SpecsChangedEvent
  }
}

// Panel state. Keyed (memory) atoms survive a hot reload; none is persisted: a tab switch starts
// over from `specs.list`, which is the contract (the open keys are lost with the run, by design).
const snapshot = atom<SpecsListResponse | null>('snapshot', null)
const loadFailed = atom<boolean>('loadFailed', false)
const ui = atom<PanelUi>('ui', INITIAL_UI)
/** Reason of the last open that failed (`missing`, `host`, `invalid`, `unknown`), or null. */
const openError = atom<string | null>('openError', null)

/** What one panel run owns: its sync, the open-race token and whether it is still alive. */
interface Run {
  sync: Sync
  opens: Latest
  alive: boolean
}

function newRun(): Run {
  const run: Run = {
    alive: true,
    opens: latest(),
    sync: createSync({
      // The time limit is explicit and well above what the worker may take (see `REQUEST_TIMEOUT_MS`).
      // `open` is read when the request STARTS (a queued refresh asks for what is open by then), from
      // the snapshot on screen, and goes only when a spec is open: the first request (`mount`) has none.
      fetch: () => plugin.request(SPECS_LIST, specsListInput(), { timeoutMs: REQUEST_TIMEOUT_MS }),
      apply: (response) => {
        set(snapshot, response)
        set(loadFailed, false)
        // A spec that vanished (or no longer fits) must not stay in the open keys.
        commit(read(ui), response)
      },
      // The reason is not shown: a host error message is not ours to display (Art. VI).
      fail: () => set(loadFailed, true),
      now: () => timers.now(),
      after: (ms, fn) => timers.after(ms, fn)
    })
  }
  return run
}

// Replaced by `setup` on every run (a remount starts from scratch). Before `setup` has run (the bare
// component) it still serves the Retry button.
let run: Run = newRun()

/** Node key -> target for the current snapshot; empty when there is none or it cannot be read. */
function targetsOf(): ReadonlyMap<string, NodeTarget> {
  const current = read(snapshot)
  try {
    return current ? buildActions(current) : new Map()
  } catch {
    return new Map()
  }
}

/** What `specs.list` is sent with: the open specs as ids, or nothing at all when none is open. */
function specsListInput(): SpecsListRequest | undefined {
  const open = openSpecsOf(read(ui), targetsOf())
  return open.length > 0 ? { open } : undefined
}

/**
 * Stores `next` after `settle` dropped what the cap left no room to open (a no-op when unchanged).
 * `against` is the snapshot to settle with when it was just set (a `set` is batched: not yet read back).
 * Returns what is stored (a `set` is not read back at once either).
 */
function commit(next: PanelUi, against: SpecsListResponse | null = read(snapshot)): PanelUi {
  const current = against
  const settled = current ? settle(current, next) : next
  if (settled !== read(ui)) set(ui, settled)
  return settled
}

/**
 * Stores what a toggle or a press made of the state and, when the set of open specs changed, asks the
 * worker again: the tasks travel only for the specs that are open, so opening or closing one is a new
 * question. A group toggle, a press on a spec that is already open, on a group or on a leaf, and an
 * open the cap refused leave the set alone and ask nothing; a burst is coalesced by the sync (one in
 * flight, one queued).
 */
function commitAndAsk(mine: Run, before: PanelUi, next: PanelUi): void {
  const after = commit(next)
  if (!sameSpecKeys(before, after)) void mine.sync.refresh('changed')
}

function onToggle(change: { key: string; expanded: boolean }): void {
  const before = read(ui)
  commitAndAsk(run, before, toggleNode(before, targetsOf(), change))
}

async function onAction({ key }: { key: string }): Promise<void> {
  const mine = run
  const before = read(ui)
  const pressed = pressNode(before, targetsOf(), key)
  commitAndAsk(mine, before, pressed.ui)
  if (!pressed.open) return
  const token = mine.opens.begin()
  set(openError, null)
  let reason: string | null
  try {
    const response = await plugin.request(ARTIFACT_OPEN, pressed.open, { timeoutMs: REQUEST_TIMEOUT_MS })
    reason = response.opened ? null : response.reason
  } catch {
    // The request itself failed (rejected, timed out, malformed answer): a reason of its own.
    reason = 'unknown'
  }
  if (!mine.alive) return
  // The list the person pressed on is older than the disk: ask again (the worker also rereads). This
  // is about the data, so it happens even when a newer press has made this answer's message moot.
  if (reason === 'missing' || reason === 'invalid') void mine.sync.refresh('open-error')
  // Two opens can be in flight: only the newest one may say what is on screen.
  if (mine.opens.isCurrent(token)) set(openError, reason)
}

/**
 * Starts a run: asks for the list as soon as the panel runs (the `post` of the worker can arrive late
 * or never, and a tab switch ended the previous run), listens for `specs.changed` and beats every
 * minute. The run ends with the panel: the timer and the listener go, and a late answer is ignored.
 */
export function setup(ctx: PanelContext): () => void {
  run.alive = false
  run.sync.dispose()
  const mine = (run = newRun())
  ctx.subscriptions.push(plugin.on(SPECS_CHANGED, () => void mine.sync.refresh('changed')))
  const timer = setInterval(() => void mine.sync.refresh('heartbeat'), HEARTBEAT_MS)
  void mine.sync.refresh('mount')
  return () => {
    clearInterval(timer)
    mine.alive = false
    mine.sync.dispose()
  }
}

export default function Panel() {
  const current = read(snapshot)
  if (current === null) {
    if (!read(loadFailed)) return <EmptyState title="Loading specs…" />
    return (
      <EmptyState title={UNAVAILABLE_MESSAGE}>
        <Button variant="outline" onPress={() => void run.sync.refresh('retry')}>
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
