// Runs with `orca plugin test` (Node, no Orca window): the panel mounts on Orca's own runtime and the
// kit presses real Tree items, so a press reaches `plugin.request` as it does in Orca. `orca plugin
// check` cannot do this (it only renders). Synthetic data from panel.check.ts; never loaded by Orca.
import { mock } from 'node:test'
import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import type { TestPanel } from 'orca/testing'
import * as panel from './panel'
import { timers } from './panelTimers'
import { empty, huge, list, remote, withTasks } from './panelFixtures'
import type { ArtifactOpenRequest, SpecRow, SpecsListRequest, SpecsListResponse, TaskRow } from './protocol'

/** `inputs` is what each `specs.list` was sent with, in order (`undefined`: no input at all). */
type Calls = { list: number; open: ArtifactOpenRequest[]; inputs: (SpecsListRequest | undefined)[] }

async function start(
  snapshot: SpecsListResponse | ((input?: SpecsListRequest) => SpecsListResponse | Promise<SpecsListResponse>),
  open: (input: ArtifactOpenRequest) => unknown = () => ({ opened: true })
): Promise<{ view: TestPanel; calls: Calls; host: ReturnType<typeof mockHost> }> {
  const calls: Calls = { list: 0, open: [], inputs: [] }
  const host = mockHost({
    requests: {
      'specs.list': (input?: SpecsListRequest) => {
        calls.list++
        calls.inputs.push(input)
        return typeof snapshot === 'function' ? snapshot(input) : snapshot
      },
      'artifact.open': (input: ArtifactOpenRequest) => {
        calls.open.push(input)
        return open(input)
      }
    } as never
  })
  const view = await mount(panel, { host })
  return { view, calls, host }
}

const tree = (view: TestPanel) => {
  const found = view.find({ type: 'Tree' })
  assert.ok(found, 'a Tree is drawn')
  return found
}

/** The `expanded` the panel hands to the Tree: what Orca adopts as its open rows. */
const expandedProp = (view: TestPanel): string[] => {
  const snapshot = view.tree()
  assert.ok(snapshot && typeof snapshot === 'object')
  const found = JSON.stringify(snapshot)
  const parsed = JSON.parse(found) as { children?: { type: string; props: { expanded: string[] } }[] }
  const node = parsed.children?.find((c) => c.type === 'Tree')
  assert.ok(node, 'a Tree is drawn')
  return node.props.expanded
}

const FEATURE = 'ws-feature'
const SPEC = `${FEATURE}/0003-sprocket`
/** A spec with spec, plan and tasks (the 0003 one has only its spec). */
const GADGET = 'ws-main/0002-gadget'

test('asks for specs.list once on mount and draws the groups open and the specs closed', async () => {
  const { view, calls } = await start(list)
  assert.equal(calls.list, 1)
  assert.deepEqual(expandedProp(view), ['ws-main', FEATURE])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('pressing a spec opens it, and its artifacts then show', async () => {
  const { view } = await start(list)
  await view.activateItem(tree(view), SPEC)
  assert.ok(expandedProp(view).includes(SPEC))
  const items = (JSON.parse(JSON.stringify(view.tree())).children[0].props.items as { children: { children: { label: string }[] }[] }[])
  assert.deepEqual(items[1].children[0].children.map((c) => c.label), ['spec.md']) // 0003 has no plan or tasks
  await view.unmount()
})

test('toggling a spec opens and closes it (the open keys live in the panel)', async () => {
  const { view } = await start(list)
  await view.expand(tree(view), SPEC)
  assert.ok(expandedProp(view).includes(SPEC))
  await view.collapse(tree(view), SPEC)
  assert.ok(!expandedProp(view).includes(SPEC))
  await view.unmount()
})

test('pressing a leaf asks the worker to open it with the raw ids, and nothing else', async () => {
  const { view, calls } = await start(list)
  await view.expand(tree(view), SPEC)
  await view.activateItem(tree(view), `${SPEC}/spec`)
  assert.deepEqual(calls.open, [{ workspaceId: FEATURE, specDirName: '0003-sprocket', artifact: 'spec' }])
  assert.equal(view.find({ role: 'alert' }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('pressing a group folds it and unfolds it again, without opening anything', async () => {
  const { view, calls } = await start(list)
  await view.activateItem(tree(view), FEATURE)
  assert.deepEqual(expandedProp(view), ['ws-main'])
  await view.activateItem(tree(view), FEATURE)
  assert.deepEqual(expandedProp(view), ['ws-main', FEATURE])
  assert.deepEqual(calls.open, [])
  await view.unmount()
})

test('a refused open shows its fixed message above the list, which stays', async () => {
  const { view } = await start(list, () => ({ opened: false, reason: 'missing' }))
  await view.expand(tree(view), SPEC)
  await view.activateItem(tree(view), `${SPEC}/spec`)
  assert.ok(view.find({ text: 'That file no longer exists' }))
  assert.ok(view.find({ type: 'Tree' }))
  await view.unmount()
})

test('a failing request (not a refusal) is the unknown reason, and the next press clears it', async () => {
  let fail = true
  const { view } = await start(list, () => {
    if (fail) throw hostError('timeout')
    return { opened: true }
  })
  await view.expand(tree(view), SPEC)
  await view.activateItem(tree(view), `${SPEC}/spec`)
  assert.ok(view.find({ text: 'The file could not be opened' }))
  fail = false
  await view.activateItem(tree(view), `${SPEC}/spec`)
  assert.equal(view.find({ text: 'The file could not be opened' }), null)
  await view.unmount()
})

test('empty and remote are messages, never a bare tree', async () => {
  const a = await start(empty)
  assert.ok(a.view.find({ text: 'No specs found under `specs/`' }))
  assert.equal(a.view.find({ type: 'Tree' }), null)
  await a.view.unmount()
  const b = await start(remote)
  assert.ok(b.view.find({ text: 'Only local workspaces are read' }))
  assert.equal(b.view.find({ type: 'Tree' }), null)
  await b.view.unmount()
})

test('a list that failed to load offers Retry, and Retry loads it', async () => {
  let ok = false
  const { view, calls } = await start(() => {
    if (!ok) throw hostError('unavailable')
    return list
  })
  assert.equal(view.find({ type: 'Tree' }), null)
  ok = true
  await view.press({ role: 'button', text: 'Retry' })
  assert.equal(calls.list, 2)
  assert.ok(view.find({ type: 'Tree' }))
  await view.unmount()
})

test('a big list opens a spec without the Tree ever holding more than it takes', async () => {
  const { view } = await start(huge)
  await view.expand(tree(view), 'ws-a/0001-thing')
  assert.ok(expandedProp(view).includes('ws-a/0001-thing'))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('a spec that the cap leaves no room to open stays closed, and Orca is told to drop its own open row', async () => {
  // 1899 specs + the group row fill the Tree exactly; opening one near the end needs 3 more slots.
  const fullGroup: SpecsListResponse = {
    ...list,
    groups: [{ ...list.groups[0], specs: Array.from({ length: 1899 }, (_, i) => {
      const n = String(i + 1).padStart(4, '0')
      return { ...list.groups[0].specs[0], specDirName: `${n}-thing`, specId: n, title: `Thing ${n}` }
    }) }]
  }
  const { view } = await start(fullGroup)
  const last = 'ws-main/1898-thing'
  const before = expandedProp(view)
  await view.expand(tree(view), last)
  const after = expandedProp(view)
  assert.ok(!after.includes(last), 'the refused spec is not handed to the Tree as open')
  assert.notDeepEqual(after, before, 'the list changed, so Orca replaces its own record with it')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the first thing drawn, before any list arrives, is the loading text', async () => {
  // The bare component: `setup` (which asks for the list) does not run, so this is the initial state.
  let asked = 0
  const host = mockHost({
    requests: { 'specs.list': () => (asked++, list) } as never
  })
  const view = await mount(panel.default, { host })
  assert.ok(view.find({ text: 'Loading specs…' }))
  assert.equal(view.find({ type: 'Tree' }), null)
  assert.equal(asked, 0)
  await view.unmount()
})

test('ids with characters the key escapes reach the worker as they are', async () => {
  const odd: SpecsListResponse = {
    ...list,
    groups: [{ ...list.groups[0], workspaceId: 'ws/a%b', specs: [{ ...list.groups[0].specs[0], specDirName: '0001-a/b' }] }]
  }
  const { view, calls } = await start(odd)
  const [groupKey] = expandedProp(view)
  const specKey = `${groupKey}/0001-a%2Fb`
  await view.expand(tree(view), specKey)
  await view.activateItem(tree(view), `${specKey}/tasks`)
  assert.deepEqual(calls.open, [{ workspaceId: 'ws/a%b', specDirName: '0001-a/b', artifact: 'tasks' }])
  await view.unmount()
})

// ---------------------------------------------------------------------------------------------
// T028: live updates, remount, stale answers, open errors, heartbeat. Synthetic data only.
// ---------------------------------------------------------------------------------------------

const at = (rev: number, extra: Partial<SpecsListResponse> = {}): SpecsListResponse => ({ ...list, epoch: 'run-1', rev, ...extra })

/** `list` with one more spec in the focused worktree: what a new `spec.md` on disk looks like. */
const withSpec = (rev: number, epoch = 'run-1'): SpecsListResponse => ({
  ...list,
  epoch,
  rev,
  groups: [
    list.groups[0],
    {
      ...list.groups[1],
      specs: [...list.groups[1].specs, { ...list.groups[0].specs[1], specDirName: '0004-gizmo', specId: '0004', title: 'Gizmo' }]
    }
  ]
})

/** Labels of every row the Tree was given, groups and specs, flattened. */
const labels = (view: TestPanel): string[] => {
  const parsed = JSON.parse(JSON.stringify(view.tree())) as { children: { type: string; props: { items: Item[] } }[] }
  const node = parsed.children.find((c) => c.type === 'Tree')
  assert.ok(node, 'a Tree is drawn')
  const out: string[] = []
  const walk = (items: Item[]): void => items.forEach((i) => (out.push(i.label), walk(i.children ?? [])))
  walk(node.props.items)
  return out
}
type Item = { label: string; children?: Item[] }

/** A promise settled by hand: holds a request in flight. */
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open!: (value: T) => void
  const promise = new Promise<T>((resolve) => (open = resolve))
  return { promise, open }
}

/**
 * Runs `body` with the clocks the panel reads held by the test: `Date`, the heartbeat (`setInterval`)
 * and the panel's own one-shot timer (`timers.after` and `timers.now`, swapped here because the kit waits on `setTimeout` itself).
 * `tick(ms)` moves them together, firing what comes due in order.
 */
async function withClock(body: (clock: { tick(ms: number): void; owed(): number }) => Promise<void>): Promise<void> {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })
  const realAfter = timers.after
  const realNow = timers.now
  timers.now = () => Date.now() // the kit's clock: the wall clock it fakes
  const pending: { at: number; fn: () => void }[] = []
  timers.after = (ms, fn) => {
    const timer = { at: Date.now() + ms, fn }
    pending.push(timer)
    return () => void pending.splice(pending.indexOf(timer) >>> 0, pending.includes(timer) ? 1 : 0)
  }
  try {
    await body({
      owed: () => pending.length,
      tick: (ms) => {
        const target = Date.now() + ms
        for (;;) {
          const next = pending.filter((t) => t.at <= target).sort((x, y) => x.at - y.at)[0]
          mock.timers.tick(Math.max(0, (next ? next.at : target) - Date.now()))
          if (!next) return
          pending.splice(pending.indexOf(next), 1)
          next.fn()
        }
      }
    })
  } finally {
    timers.after = realAfter
    timers.now = realNow
    mock.timers.reset()
  }
}

test('live: a specs.changed makes the panel ask for the list again and draw what came', async () => {
  let current = at(1)
  const { view, calls } = await start(() => current)
  assert.ok(!labels(view).includes('0004 — Gizmo'))
  current = withSpec(2)
  await view.post('specs.changed', { rev: 2 })
  assert.equal(calls.list, 2)
  assert.ok(labels(view).includes('0004 — Gizmo'), 'the new spec is drawn')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('live: the event is a hint, the list is what is drawn (a spec that goes away is gone)', async () => {
  let current = withSpec(1)
  const { view } = await start(() => current)
  assert.ok(labels(view).includes('0004 — Gizmo'))
  current = at(2)
  await view.post('specs.changed', { rev: 2 })
  assert.ok(!labels(view).includes('0004 — Gizmo'))
  await view.unmount()
})

test('remount: a panel that just mounted asks for the list without waiting for any event, and only once per mount', async () => {
  let current = at(1)
  const first = await start(() => current)
  assert.equal(first.calls.list, 1)
  await first.view.unmount()
  current = withSpec(2) // changed while no panel was open: the event was never heard
  const second = await start(() => current)
  assert.equal(second.calls.list, 1, 'no event needed')
  assert.ok(labels(second.view).includes('0004 — Gizmo'))
  await second.view.post('specs.changed', { rev: 3 })
  assert.equal(second.calls.list, 2, 'one event, one request: the first mount left nothing subscribed')
  await second.view.unmount()
})

test('stale: an answer with a lower rev than the one shown is dropped', async () => {
  const answers = [withSpec(5), at(3), at(4)]
  const { view, calls } = await start(() => answers.shift() as SpecsListResponse)
  assert.ok(labels(view).includes('0004 — Gizmo'))
  await view.post('specs.changed', { rev: 6 })
  await view.post('specs.changed', { rev: 7 })
  assert.equal(calls.list, 3)
  assert.ok(labels(view).includes('0004 — Gizmo'), 'rev 3 and 4 are older than 5: the list shown stays')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('stale: an answer with the same rev is the same data and is drawn', async () => {
  const answers = [at(5), withSpec(5)]
  const { view } = await start(() => answers.shift() as SpecsListResponse)
  await view.post('specs.changed', { rev: 5 })
  assert.ok(labels(view).includes('0004 — Gizmo'))
  await view.unmount()
})

test('stale: a new worker run (another epoch) restarts rev at 0 and is NOT dropped', async () => {
  // The worker the panel was talking to (rev 40) was killed idle; the next request started a new one.
  const answers = [at(40), withSpec(0, 'run-2'), withSpec(7, 'run-2'), at(6, { epoch: 'run-2' })]
  const { view } = await start(() => answers.shift() as SpecsListResponse)
  assert.ok(!labels(view).includes('0004 — Gizmo'))
  await view.post('specs.changed', { rev: 0 })
  assert.ok(labels(view).includes('0004 — Gizmo'), 'rev 0 of a new run is newer than rev 40 of the old one')
  await view.post('specs.changed', { rev: 7 })
  await view.post('specs.changed', { rev: 6 })
  assert.ok(labels(view).includes('0004 — Gizmo'), 'and inside the new run the rev guard is back on')
  await view.unmount()
})

test('a burst of events while a request is in flight makes one more request, not one per event', async () => {
  const held = gate<SpecsListResponse>()
  let n = 0
  const { view, calls } = await start(() => (++n === 2 ? held.promise : at(n)))
  void view.post('specs.changed', { rev: 2 }) // request 2 is now held
  for (let rev = 3; rev < 12; rev++) void view.post('specs.changed', { rev })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.list, 2, 'nothing else starts while one is in flight')
  held.open(withSpec(11))
  await view.settled()
  await view.settled()
  assert.equal(calls.list, 3, 'one pending request runs after it')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a spec that was open and then went away comes back closed, and Orca is told to drop its own open row', async () => {
  const gone: SpecsListResponse = { ...at(2), groups: [list.groups[0], { ...list.groups[1], specs: [] }] }
  // T011: opening the spec is itself a `specs.list` (it asks for the tasks), so the second answer is that one.
  const answers = [at(1), at(1), gone, at(3)]
  const { view } = await start(() => answers.shift() as SpecsListResponse)
  await view.expand(tree(view), SPEC)
  assert.ok(expandedProp(view).includes(SPEC))
  const before = expandedProp(view)
  await view.post('specs.changed', { rev: 2 })
  assert.notDeepEqual(expandedProp(view), before, 'the list Orca is given changed, so it replaces its own record of open rows')
  await view.post('specs.changed', { rev: 3 })
  assert.ok(!expandedProp(view).includes(SPEC), 'the open key went with the spec')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('open-error: a missing file shows the message AND asks for the list again, which then draws what is left', async () => {
  let current = withSpec(1)
  const { view, calls } = await start(() => current, () => ({ opened: false, reason: 'missing' }))
  const spec = `${FEATURE}/0004-gizmo`
  await view.expand(tree(view), spec)
  assert.equal(calls.list, 2, 'mount, and the one the open asked for (T011)')
  current = at(2) // the file (and its spec) really is gone
  await view.activateItem(tree(view), `${spec}/spec`)
  assert.ok(view.find({ text: 'That file no longer exists' }))
  assert.equal(calls.list, 3, 'the list was asked for again')
  assert.ok(!labels(view).includes('0004 — Gizmo'), 'and the stale row is gone')
  assert.ok(view.find({ type: 'Tree' }))
  await view.unmount()
})

test('open-error: an invalid spec also refreshes the list', async () => {
  const { view, calls } = await start(list, () => ({ opened: false, reason: 'invalid' }))
  await view.expand(tree(view), SPEC)
  await view.activateItem(tree(view), `${SPEC}/spec`)
  assert.ok(view.find({ text: 'That spec is no longer in the list' }))
  assert.equal(calls.list, 3, 'mount, the open of the spec (T011), and the refresh after the refused open')
  await view.unmount()
})

test('open-error: a host failure or a failed request shows its message but does not refetch (the list is not the problem)', async () => {
  const host = await start(list, () => ({ opened: false, reason: 'host' }))
  await host.view.expand(tree(host.view), SPEC)
  await host.view.activateItem(tree(host.view), `${SPEC}/spec`)
  assert.ok(host.view.find({ text: 'Orca could not open the file' }))
  assert.equal(host.calls.list, 2, 'mount and the open of the spec (T011); the refused file adds none')
  await host.view.unmount()
  const failing = await start(list, () => {
    throw hostError('timeout')
  })
  await failing.view.expand(tree(failing.view), SPEC)
  await failing.view.activateItem(tree(failing.view), `${SPEC}/spec`)
  assert.ok(failing.view.find({ text: 'The file could not be opened' }))
  assert.equal(failing.calls.list, 2, 'mount and the open of the spec (T011); the failed request adds none')
  await failing.view.unmount()
})

test('open race: the answer of an older open never overwrites the error of a newer one', async () => {
  const slow = gate<unknown>()
  const { view } = await start(list, (input) => (input.artifact === 'spec' ? slow.promise : { opened: false, reason: 'missing' }))
  await view.expand(tree(view), GADGET)
  // Not awaited: Orca's `settled` waits for every host call, and the older one is held.
  const older = view.activateItem(tree(view), `${GADGET}/spec`)
  await new Promise((resolve) => setImmediate(resolve))
  const newer = view.activateItem(tree(view), `${GADGET}/tasks`) // newer: missing
  await new Promise((resolve) => setImmediate(resolve))
  slow.open({ opened: false, reason: 'invalid' }) // the older one answers last, with another reason
  await Promise.all([older, newer])
  assert.ok(view.find({ text: 'That file no longer exists' }), 'the newer error stays')
  assert.equal(view.find({ text: 'That spec is no longer in the list' }), null)
  await view.unmount()
})

test('open race: a late failure of an older open does not mark a newer open that worked', async () => {
  const slow = gate<unknown>()
  const { view } = await start(list, (input) => (input.artifact === 'spec' ? slow.promise : { opened: true }))
  await view.expand(tree(view), GADGET)
  const older = view.activateItem(tree(view), `${GADGET}/spec`)
  await new Promise((resolve) => setImmediate(resolve))
  const newer = view.activateItem(tree(view), `${GADGET}/tasks`)
  await new Promise((resolve) => setImmediate(resolve))
  slow.open({ opened: false, reason: 'missing' })
  await Promise.all([older, newer])
  assert.equal(view.find({ text: 'That file no longer exists' }), null)
  assert.equal(view.find({ role: 'alert' }), null)
  await view.unmount()
})

test('heartbeat: a specs.list every minute keeps the worker alive, and stops when the panel closes', async () => {
  await withClock(async (clock) => {
    const { view, calls } = await start(at(1))
    assert.equal(calls.list, 1)
    clock.tick(59_000)
    await view.settled()
    assert.equal(calls.list, 1, 'not before the minute')
    clock.tick(1_000)
    await view.settled()
    assert.equal(calls.list, 2)
    clock.tick(60_000)
    await view.settled()
    assert.equal(calls.list, 3)
    await view.unmount()
    clock.tick(10 * 60_000)
    assert.equal(calls.list, 3, 'the timer died with the panel')
  })
})

test('heartbeat: a remount does not stack a second timer on the first', async () => {
  await withClock(async (clock) => {
    const first = await start(at(1))
    await first.view.unmount()
    const second = await start(at(1))
    clock.tick(60_000)
    await second.view.settled()
    assert.equal(second.calls.list, 2)
    assert.equal(first.calls.list, 1)
    await second.view.unmount()
  })
})

test('the requests carry a time limit well above the worker wait and never below the 30 s default', async () => {
  const { view, host } = await start(list)
  await view.expand(tree(view), SPEC)
  await view.activateItem(tree(view), `${SPEC}/spec`)
  const sent = host.callsOf('plugin.request') as { name: string; timeoutMs?: number }[]
  // T011: opening the spec in between sends a `specs.list` of its own (it carries `open`).
  assert.deepEqual(sent.map((c) => c.name), ['specs.list', 'specs.list', 'artifact.open'])
  for (const call of sent) {
    assert.ok(typeof call.timeoutMs === 'number' && call.timeoutMs >= 30_000 && call.timeoutMs <= 120_000, `${call.name}: ${call.timeoutMs}`)
  }
  await view.unmount()
})

test('a refresh that fails keeps the list on screen, and a burst of events does not become a loop of requests', async () => {
  await withClock(async (clock) => {
    let ok = true
    const { view, calls } = await start(() => {
      if (!ok) throw hostError('timeout')
      return at(1)
    })
    ok = false
    await view.post('specs.changed', { rev: 2 })
    await view.post('specs.changed', { rev: 3 })
    await view.post('specs.changed', { rev: 4 })
    assert.equal(calls.list, 2, 'one failed attempt; the others fall inside the backoff')
    assert.ok(view.find({ type: 'Tree' }), 'the list stays')
    assert.equal(view.find({ text: 'The spec list could not be displayed' }), null)
    assert.deepEqual(view.errors, [])
    clock.tick(30_000) // still failing: the owed re-read fails too, and nothing is owed any more
    await view.settled()
    assert.equal(calls.list, 3)
    clock.tick(29_000)
    await view.settled()
    assert.equal(calls.list, 3, 'no loop: one request per pause at most, and only when someone asked')
    ok = true
    clock.tick(1_000) // the heartbeat is past the backoff and recovers
    await view.settled()
    assert.equal(calls.list, 4)
    await view.unmount()
  })
})

test('events that fall inside the backoff are owed: the list is re-read when the pause ends, not a minute later', async () => {
  await withClock(async (clock) => {
    let answer: () => SpecsListResponse = () => at(1)
    const { view, calls } = await start(() => answer())
    answer = () => {
      throw hostError('unavailable')
    }
    await view.post('specs.changed', { rev: 2 }) // fails: pause of 1 s
    answer = () => withSpec(3)
    await view.post('specs.changed', { rev: 3 }) // inside the pause
    await view.post('specs.changed', { rev: 3 })
    assert.equal(calls.list, 2)
    assert.ok(!labels(view).includes('0004 — Gizmo'))
    clock.tick(1_000)
    await view.settled()
    assert.equal(calls.list, 3, 'one re-read for both events')
    assert.ok(labels(view).includes('0004 — Gizmo'))
    await view.unmount()
    clock.tick(10 * 60_000)
    assert.equal(calls.list, 3, 'and nothing runs after the panel closed')
  })
})

test('the heartbeat is a heartbeat: it does not queue behind a request in flight', async () => {
  await withClock(async (clock) => {
    const held = gate<SpecsListResponse>()
    let n = 0
    const { view, calls } = await start(() => (++n === 2 ? held.promise : at(n)))
    void view.post('specs.changed', { rev: 2 }) // request 2 is held
    await new Promise((resolve) => setImmediate(resolve))
    clock.tick(60_000) // the heartbeat finds it in flight
    held.open(at(2))
    await view.settled()
    await view.settled()
    assert.equal(calls.list, 2, 'nothing was queued by the beat')
    await view.unmount()
  })
})

test('a new press clears the previous open error at once, before its own answer', async () => {
  const slow = gate<unknown>()
  const { view } = await start(list, (input) => (input.artifact === 'spec' ? { opened: false, reason: 'missing' } : slow.promise))
  await view.expand(tree(view), GADGET)
  await view.activateItem(tree(view), `${GADGET}/spec`)
  assert.ok(view.find({ text: 'That file no longer exists' }))
  const second = view.activateItem(tree(view), `${GADGET}/tasks`) // held in flight
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(view.find({ text: 'That file no longer exists' }), null, 'the old message is gone while the new open is pending')
  slow.open({ opened: true })
  await second
  await view.unmount()
})

test('an answer that arrives after the panel closed changes nothing and throws nothing', async () => {
  const held = gate<SpecsListResponse>()
  let n = 0
  const { view } = await start(() => (++n === 2 ? held.promise : at(1)))
  void view.post('specs.changed', { rev: 2 })
  await new Promise((resolve) => setImmediate(resolve))
  await view.unmount()
  held.open(withSpec(2))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(view.errors, [])
})

test('the panel module exports only what Orca reads: default and setup', () => {
  assert.deepEqual(Object.keys(panel).sort(), ['default', 'setup'])
})

test('valid, malformed, valid: a malformed answer is reported, the real epoch is not lost, and the next good answers are drawn', async () => {
  const answers = [at(1), { rev: 2, groups: [] } as unknown as SpecsListResponse, withSpec(3), at(4)]
  const { view, calls } = await start(() => answers.shift() as SpecsListResponse)
  await view.post('specs.changed', { rev: 2 })
  assert.ok(view.find({ text: /No specs found|could not be displayed/ }), 'the malformed answer is shown as what it is')
  await view.post('specs.changed', { rev: 3 })
  assert.ok(labels(view).includes('0004 — Gizmo'), 'the answer after it is not taken for an old one')
  await view.post('specs.changed', { rev: 4 })
  assert.ok(!labels(view).includes('0004 — Gizmo'), 'and neither is the next')
  assert.equal(calls.list, 4)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('an answer that is not an object is a failed load: the message with Retry, no spinner, and Retry works', async () => {
  let answer: unknown = null
  const { view, calls } = await start(() => answer as SpecsListResponse)
  assert.equal(view.find({ type: 'Tree' }), null)
  assert.ok(view.find({ text: /The spec list could not be displayed/ }))
  assert.equal(view.find({ text: /Loading specs/ }), null)
  answer = list
  await view.press({ role: 'button', text: 'Retry' })
  assert.equal(calls.list, 2)
  assert.ok(view.find({ type: 'Tree' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a null answer while a list is shown keeps the list and does not loop', async () => {
  await withClock(async (clock) => {
    let answer: unknown = at(1)
    const { view, calls } = await start(() => answer as SpecsListResponse)
    answer = null
    await view.post('specs.changed', { rev: 2 })
    await view.post('specs.changed', { rev: 3 })
    assert.equal(calls.list, 2)
    assert.ok(view.find({ type: 'Tree' }))
    answer = withSpec(4)
    clock.tick(1_000)
    await view.settled()
    assert.ok(labels(view).includes('0004 — Gizmo'), 'recovered when the pause ended')
    await view.unmount()
  })
})

// ---------------------------------------------------------------------------------------------
// 0039 T011: the panel asks for the tasks of the specs that are open (`specs.list` with `open`), and
// asks again when a spec opens or closes. The fake worker below answers as the real one does: `tasks`
// only on the rows named in `open`. Synthetic data only.
// ---------------------------------------------------------------------------------------------

type Leaf = { key: string; label: string; description?: string; icon?: string; children?: Leaf[] }

/** Every node the Tree was given, depth first (key, label, description, icon). */
const nodes = (view: TestPanel): Leaf[] => {
  const parsed = JSON.parse(JSON.stringify(view.tree())) as { children: { type: string; props: { items: Leaf[] } }[] }
  const found = parsed.children.find((c) => c.type === 'Tree')
  assert.ok(found, 'a Tree is drawn')
  const out: Leaf[] = []
  const walk = (items: Leaf[]): void => items.forEach((i) => (out.push(i), walk(i.children ?? [])))
  walk(found.props.items)
  return out
}
const nodeOf = (view: TestPanel, key: string): Leaf => {
  const found = nodes(view).find((n) => n.key === key)
  assert.ok(found, `${key} is drawn`)
  return found
}
/** The task leaves under a spec key, in the order drawn. */
const taskLeaves = (view: TestPanel, specKey: string): Leaf[] => nodes(view).filter((n) => n.key.startsWith(`${specKey}/t:`))
/** The props the panel gives the Tree (its `selected` is Orca's to keep, never the panel's). */
const treeProps = (view: TestPanel): Record<string, unknown> => {
  const parsed = JSON.parse(JSON.stringify(view.tree())) as { children: { type: string; props: Record<string, unknown> }[] }
  const found = parsed.children.find((c) => c.type === 'Tree')
  assert.ok(found, 'a Tree is drawn')
  return found.props
}

const WS = 'ws-tasks'
const GIZMO = `${WS}/0004-gizmo`
const COG = `${WS}/0005-cog`
/** A row of `withTasks` as the worker sends it when the spec is NOT open: counters, no `tasks`. */
const plainRow = (key: 0 | 1, over: Partial<SpecRow> = {}): SpecRow => {
  const { tasks: _tasks, ...rest } = withTasks.groups[0].specs[key]
  return { ...rest, ...over }
}
const world = (rev: number, ...groups: SpecsListResponse['groups']): SpecsListResponse => ({ ...withTasks, epoch: 'run-1', rev, groups })
const wsGroup = (specs: SpecRow[], over: Partial<SpecsListResponse['groups'][number]> = {}): SpecsListResponse['groups'][number] => ({
  ...withTasks.groups[0],
  specs,
  ...over
})
const task = (id: string, status: TaskRow['status'], title = `Step ${id}`): TaskRow => ({ id, title, status })

/** What the real worker does with `open`: `tasks` on the rows named there, and only on those. */
function serve(
  base: () => SpecsListResponse,
  tasksOf: () => Record<string, TaskRow[] | undefined>
): (input?: SpecsListRequest) => SpecsListResponse {
  return (input) => {
    const asked = new Set((input?.open ?? []).map((o) => `${o.workspaceId}/${o.specDirName}`))
    const current = base()
    return {
      ...current,
      groups: current.groups.map((g) => ({
        ...g,
        specs: g.specs.map((r) => {
          const key = `${g.workspaceId}/${r.specDirName}`
          const tasks = tasksOf()[key]
          return asked.has(key) && tasks ? { ...r, tasks } : r
        })
      }))
    }
  }
}

const five = (): TaskRow[] => [task('T001', 'done'), task('T002', 'done'), task('T003', 'done'), task('T004', 'in_progress'), task('T005', 'pending')]
const OPEN_GIZMO = { open: [{ workspaceId: WS, specDirName: '0004-gizmo' }] }

test('tasks: the first request goes without open, and opening a spec asks again with it; the leaves arrive with the spec still open and the selection untouched', async () => {
  const tasks = withTasks.groups[0].specs[0].tasks as TaskRow[]
  const { view, calls } = await start(serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: tasks })))
  assert.equal(calls.list, 1)
  assert.equal(calls.inputs[0], undefined, 'mount sends no input: the first request is the one of today')
  await view.selectItem(tree(view), GIZMO)
  const selected = view.valueOf(tree(view))
  assert.equal(selected, GIZMO, 'the row is selected (Orca keeps this, not the panel)')
  await view.expand(tree(view), GIZMO)
  assert.equal(calls.list, 2, 'one request for the toggle')
  assert.deepEqual(calls.inputs[1], OPEN_GIZMO)
  assert.ok(expandedProp(view).includes(GIZMO), 'the spec stays open after the answer')
  const leaves = taskLeaves(view, GIZMO)
  assert.deepEqual(leaves.map((l) => l.key), tasks.map((t) => `${GIZMO}/t:${t.id}`))
  assert.deepEqual(leaves.map((l) => l.label), ['T001 — First step', 'T002 — Second step', 'T003 — Third step', 'T004 — Fourth step', 'T005 — Fifth step', 'T006 — Sixth step'])
  assert.deepEqual(leaves.map((l) => l.description), ['done', 'done', 'in progress', 'blocked', 'pending', 'unknown'])
  assert.deepEqual(leaves.map((l) => l.icon), ['check', 'check', 'play', 'error', 'more', 'info'])
  assert.deepEqual(nodes(view).filter((n) => n.key.startsWith(`${GIZMO}/`) && !n.key.includes('/t:')).map((n) => n.label), ['spec.md', 'plan.md', 'tasks.md'])
  assert.deepEqual(view.valueOf(tree(view)), selected, 'the selection did not move when the leaves arrived')
  assert.equal(treeProps(view).selected, undefined, 'and the panel never drives it')
  assert.equal(view.find({ text: /Loading/ }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('tasks: closing a spec asks again without it, and with none open the request has no input at all', async () => {
  const { view, calls, host } = await start(serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five(), [COG]: [] })))
  await view.expand(tree(view), GIZMO)
  await view.expand(tree(view), COG)
  assert.deepEqual(calls.inputs[2], { open: [{ workspaceId: WS, specDirName: '0004-gizmo' }, { workspaceId: WS, specDirName: '0005-cog' }] }, 'in the order they were opened')
  await view.collapse(tree(view), GIZMO)
  assert.equal(calls.list, 4)
  assert.deepEqual(calls.inputs[3], { open: [{ workspaceId: WS, specDirName: '0005-cog' }] })
  assert.equal(taskLeaves(view, GIZMO).length, 0, 'a closed spec draws no tasks')
  await view.collapse(tree(view), COG)
  assert.equal(calls.list, 5)
  assert.equal(calls.inputs[4], undefined, 'nothing open: no input, as before')
  const sent = host.callsOf('plugin.request') as { name: string; input?: unknown }[]
  assert.equal(sent[4].input, undefined)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: folding or unfolding a worktree group sends no request, even with a spec open', async () => {
  const { view, calls } = await start(serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five() })))
  await view.expand(tree(view), GIZMO)
  assert.equal(calls.list, 2)
  await view.activateItem(tree(view), WS) // folds the group
  assert.ok(!expandedProp(view).includes(WS))
  await view.activateItem(tree(view), WS) // unfolds it
  assert.ok(expandedProp(view).includes(WS))
  await view.collapse(tree(view), WS)
  await view.expand(tree(view), WS)
  assert.equal(calls.list, 2, 'a group toggle never asks the worker')
  assert.ok(expandedProp(view).includes(GIZMO), 'and the spec inside stays open')
  await view.unmount()
})

test('tasks live: with a spec open a status change moves the leaf and the row counter, a new task lands at the end, and the spec never closes', async () => {
  const state = { rev: 1, tasks: five(), hasTasks: true }
  const row = () => plainRow(0, { tasksDone: state.tasks.filter((t) => t.status === 'done').length, tasksTotal: state.tasks.length, hasTasks: state.hasTasks })
  const { view, calls } = await start(serve(() => world(state.rev, wsGroup([row(), plainRow(1)])), () => ({ [GIZMO]: state.tasks })))
  await view.expand(tree(view), GIZMO)
  assert.ok(nodeOf(view, GIZMO).description?.includes('3/5 tasks'))
  assert.deepEqual(taskLeaves(view, GIZMO).slice(3).map((l) => [l.description, l.icon]), [['in progress', 'play'], ['pending', 'more']])
  const asked = calls.list

  state.tasks = state.tasks.map((t) => (t.id === 'T004' ? task('T004', 'done') : t))
  state.rev = 2
  await view.post('specs.changed', { rev: 2 })
  assert.equal(calls.list, asked + 1)
  assert.deepEqual(calls.inputs.at(-1), OPEN_GIZMO, 'a changed hint re-asks WITH open')
  assert.deepEqual(taskLeaves(view, GIZMO).slice(3).map((l) => [l.description, l.icon]), [['done', 'check'], ['pending', 'more']])
  assert.ok(nodeOf(view, GIZMO).description?.includes('4/5 tasks'), 'the counter moved with the leaf')
  assert.ok(expandedProp(view).includes(GIZMO), 'no collapse')

  state.tasks = [...state.tasks, task('T006', 'pending', 'Late addition')]
  state.rev = 3
  await view.post('specs.changed', { rev: 3 })
  const leaves = taskLeaves(view, GIZMO)
  assert.equal(leaves.length, 6)
  assert.equal(leaves.at(-1)?.label, 'T006 — Late addition', 'the new task is at the end')
  assert.ok(nodeOf(view, GIZMO).description?.includes('4/6 tasks'))
  assert.ok(expandedProp(view).includes(GIZMO))

  state.tasks = [] // tasks.md was deleted: the worker answers the row without it and `tasks: []`
  state.hasTasks = false
  state.rev = 4
  await view.post('specs.changed', { rev: 4 })
  assert.deepEqual(calls.inputs.at(-1), OPEN_GIZMO)
  assert.equal(taskLeaves(view, GIZMO).length, 0, 'the leaves are gone')
  assert.equal(nodes(view).find((n) => n.key === `${GIZMO}/tasks`), undefined, 'and so is the tasks.md leaf')
  assert.ok(nodeOf(view, GIZMO), 'the spec is still listed')
  assert.ok(!nodeOf(view, GIZMO).description?.includes('tasks'))
  assert.ok(expandedProp(view).includes(GIZMO))
  assert.deepEqual(view.errors, [])
  assert.equal(view.find({ role: 'alert' }), null)
  await view.unmount()
})

/** Two worktrees with the same spec dir and the same T001: only the worktree tells them apart. */
const twins = (focus: 'ws-one' | 'ws-two' = 'ws-two'): SpecsListResponse =>
  world(
    1,
    wsGroup([plainRow(0, { specDirName: '0007-twin', specId: '0007', title: 'Twin' })], { workspaceId: 'ws-one', name: 'one', current: focus === 'ws-one' }),
    wsGroup([plainRow(0, { specDirName: '0007-twin', specId: '0007', title: 'Twin' })], { workspaceId: 'ws-two', name: 'two', current: focus === 'ws-two' })
  )
const TWIN_TASKS = { 'ws-one/0007-twin': [task('T001', 'done', 'Same id')], 'ws-two/0007-twin': [task('T001', 'pending', 'Same id')] }

test('tasks: pressing a task opens the tasks.md of its own spec and worktree, even when two worktrees share the spec dir and the task id', async () => {
  const { view, calls } = await start(serve(() => twins(), () => TWIN_TASKS))
  await view.expand(tree(view), 'ws-one/0007-twin')
  await view.expand(tree(view), 'ws-two/0007-twin')
  assert.deepEqual(calls.inputs.at(-1), { open: [{ workspaceId: 'ws-one', specDirName: '0007-twin' }, { workspaceId: 'ws-two', specDirName: '0007-twin' }] })
  assert.equal(nodeOf(view, 'ws-one/0007-twin/t:T001').description, 'done')
  assert.equal(nodeOf(view, 'ws-two/0007-twin/t:T001').description, 'pending')
  await view.activateItem(tree(view), 'ws-two/0007-twin/t:T001')
  assert.deepEqual(calls.open, [{ workspaceId: 'ws-two', specDirName: '0007-twin', artifact: 'tasks' }])
  await view.activateItem(tree(view), 'ws-one/0007-twin/t:T001')
  assert.deepEqual(calls.open.at(-1), { workspaceId: 'ws-one', specDirName: '0007-twin', artifact: 'tasks' })
  assert.equal(calls.open.length, 2)
  assert.equal(view.find({ role: 'alert' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: a task of a worktree that is not in focus opens through the same artifact.open, and nothing else is sent', async () => {
  const { view, calls, host } = await start(serve(() => twins('ws-two'), () => TWIN_TASKS))
  await view.expand(tree(view), 'ws-one/0007-twin') // ws-one is not the focused worktree
  await view.activateItem(tree(view), 'ws-one/0007-twin/t:T001')
  assert.deepEqual(calls.open, [{ workspaceId: 'ws-one', specDirName: '0007-twin', artifact: 'tasks' }])
  const names = (host.callsOf('plugin.request') as { name: string }[]).map((c) => c.name)
  assert.deepEqual(names, ['specs.list', 'specs.list', 'artifact.open'], 'the focus move is the worker, not a second request of the panel')
  assert.equal(view.find({ role: 'alert' }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('tasks: pressing a task whose tasks.md is gone shows the message, asks for the list again with open, and the leaves go', async () => {
  const state = { tasks: five(), hasTasks: true, rev: 1 }
  const row = () => plainRow(0, { hasTasks: state.hasTasks, tasksTotal: state.tasks.length })
  const { view, calls } = await start(serve(() => world(state.rev, wsGroup([row(), plainRow(1)])), () => ({ [GIZMO]: state.tasks })), () => ({ opened: false, reason: 'missing' }))
  await view.expand(tree(view), GIZMO)
  assert.equal(taskLeaves(view, GIZMO).length, 5)
  const asked = calls.list
  state.tasks = [] // the file went away after the list
  state.hasTasks = false
  state.rev = 2
  await view.activateItem(tree(view), `${GIZMO}/t:T002`)
  assert.deepEqual(calls.open, [{ workspaceId: WS, specDirName: '0004-gizmo', artifact: 'tasks' }])
  assert.ok(view.find({ text: 'That file no longer exists' }), 'the message of the 0037')
  assert.equal(calls.list, asked + 1, 'and the list was asked for again')
  assert.deepEqual(calls.inputs.at(-1), OPEN_GIZMO)
  assert.equal(taskLeaves(view, GIZMO).length, 0)
  assert.ok(view.find({ type: 'Tree' }), 'no lock-up')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

/** One worktree with `count` specs, each with its three artifacts; the key of the n-th is `ws-main/NNNN-thing`. */
const crowd = (count: number): SpecsListResponse => ({
  ...list,
  groups: [
    {
      ...list.groups[0],
      specs: Array.from({ length: count }, (_, i) => {
        const n = String(i + 1).padStart(4, '0')
        return { ...list.groups[0].specs[0], specDirName: `${n}-thing`, specId: n, title: `Thing ${n}` }
      })
    }
  ]
})
const crowdKey = (n: number) => `ws-main/${String(n).padStart(4, '0')}-thing`

test('tasks: with more than 100 specs open the request names exactly 100, the first ones opened', async () => {
  const { view, calls } = await start(crowd(120))
  for (let n = 1; n <= 105; n++) await view.expand(tree(view), crowdKey(n))
  assert.equal(calls.list, 106)
  assert.ok(calls.inputs.slice(1).every((i) => (i?.open?.length ?? 0) <= 100), 'never more than 100')
  const last = calls.inputs.at(-1)?.open ?? []
  assert.equal(last.length, 100)
  assert.deepEqual(last[0], { workspaceId: 'ws-main', specDirName: '0001-thing' })
  assert.deepEqual(last[99], { workspaceId: 'ws-main', specDirName: '0100-thing' })
  assert.equal(calls.inputs[100]?.open?.length, 100, 'the 100th spec still goes out whole')
  assert.ok(expandedProp(view).includes(crowdKey(105)), 'the 105th is open on screen, only without tasks')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: a spec that vanished from the list is dropped, and the next request has no input once none is left open', async () => {
  let rev = 1
  const { view, calls } = await start(() => ({ ...world(rev, wsGroup(rev === 1 ? [plainRow(0), plainRow(1)] : [plainRow(1)])) }))
  await view.expand(tree(view), GIZMO)
  rev = 2
  await view.post('specs.changed', { rev: 2 })
  assert.deepEqual(calls.inputs.at(-1), OPEN_GIZMO, 'it was still open when this was asked')
  assert.ok(!expandedProp(view).includes(GIZMO))
  rev = 3
  await view.post('specs.changed', { rev: 3 })
  assert.equal(calls.inputs.at(-1), undefined, 'the vanished key is not sent')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: an old worker that ignores open answers rows without tasks, and the spec opens with only its artifacts, no error, no loading', async () => {
  const { view, calls } = await start(() => world(1, wsGroup([plainRow(0), plainRow(1)])))
  await view.expand(tree(view), GIZMO)
  assert.deepEqual(calls.inputs[1], OPEN_GIZMO)
  assert.deepEqual(nodes(view).filter((n) => n.key.startsWith(`${GIZMO}/`)).map((n) => n.key), [`${GIZMO}/spec`, `${GIZMO}/plan`, `${GIZMO}/tasks`])
  assert.ok(expandedProp(view).includes(GIZMO))
  assert.equal(view.find({ text: /Loading/ }), null)
  assert.equal(view.find({ role: 'alert' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: a burst of opens while a request is in flight makes one more request, which carries every spec open by then', async () => {
  const held = gate<SpecsListResponse>()
  let n = 0
  const { view, calls } = await start(() => (++n === 2 ? held.promise : crowd(5)))
  void view.expand(tree(view), crowdKey(1)) // request 2 is held, with the first spec
  await new Promise((resolve) => setImmediate(resolve))
  void view.expand(tree(view), crowdKey(2))
  void view.expand(tree(view), crowdKey(3))
  void view.expand(tree(view), crowdKey(4))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.list, 2, 'nothing else starts while one is in flight')
  held.open(crowd(5))
  await view.settled()
  await view.settled()
  assert.equal(calls.list, 3, 'one pending request runs after it')
  assert.deepEqual(calls.inputs[1]?.open?.map((o) => o.specDirName), ['0001-thing'])
  assert.deepEqual(calls.inputs[2]?.open?.map((o) => o.specDirName), ['0001-thing', '0002-thing', '0003-thing', '0004-thing'], 'asked when it starts, not when it was queued')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: the heartbeat and a changed hint carry open too', async () => {
  await withClock(async (clock) => {
    const { view, calls } = await start(serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five() })))
    await view.expand(tree(view), GIZMO)
    assert.equal(calls.list, 2)
    clock.tick(60_000)
    await view.settled()
    assert.equal(calls.list, 3, 'the heartbeat ran')
    assert.deepEqual(calls.inputs[2], OPEN_GIZMO)
    await view.post('specs.changed', { rev: 1 })
    assert.equal(calls.list, 4)
    assert.deepEqual(calls.inputs[3], OPEN_GIZMO)
    assert.equal(taskLeaves(view, GIZMO).length, 5, 'the leaves survive both')
    await view.unmount()
  })
})

// ---------------------------------------------------------------------------------------------
// T011 review: the press paths (Enter or double click on a spec), hostile snapshots, a late answer,
// the cap, and a swap of open keys inside one tick.
// ---------------------------------------------------------------------------------------------

test('tasks: pressing a closed spec (Enter or double click) opens it AND asks for its tasks, which arrive', async () => {
  const { view, calls } = await start(serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five() })))
  await view.activateItem(tree(view), GIZMO)
  assert.ok(expandedProp(view).includes(GIZMO), 'the press opened it')
  assert.equal(calls.list, 2, 'one request for the press')
  assert.deepEqual(calls.inputs[1], OPEN_GIZMO)
  assert.equal(taskLeaves(view, GIZMO).length, 5, 'and the leaves are there')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: pressing a spec already open, a group or an artifact sends no extra specs.list', async () => {
  const { view, calls } = await start(serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five() })))
  await view.expand(tree(view), GIZMO)
  assert.equal(calls.list, 2)
  await view.activateItem(tree(view), GIZMO) // open already: a press never closes
  await view.activateItem(tree(view), WS) // folds the group
  await view.activateItem(tree(view), WS) // unfolds it
  await view.activateItem(tree(view), `${GIZMO}/plan`) // an artifact leaf: artifact.open only
  await view.activateItem(tree(view), `${GIZMO}/t:T001`) // a task leaf: the same
  assert.equal(calls.list, 2)
  assert.equal(calls.open.length, 2)
  assert.ok(expandedProp(view).includes(GIZMO))
  await view.unmount()
})

test('tasks: a hostile snapshot on screen does not stop the next request, and the good list that follows recovers with the spec still open', async () => {
  let hostile = false
  let rev = 1
  const server = serve(() => world(rev, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five() }))
  // The hostile answer bypasses the fake worker (which would choke on a null group itself).
  const { view, calls } = await start((input) => (hostile ? ({ ...world(2), groups: [null as never] }) : server(input)))
  await view.expand(tree(view), GIZMO)
  assert.equal(calls.list, 2)
  hostile = true
  rev = 2
  await view.post('specs.changed', { rev: 2 })
  assert.equal(calls.list, 3)
  assert.deepEqual(calls.inputs[2], OPEN_GIZMO, 'it was asked while the good list was still on screen')
  hostile = false
  rev = 3
  await view.post('specs.changed', { rev: 3 })
  assert.equal(calls.list, 4, 'the request goes out although the list on screen cannot be read')
  assert.equal(calls.inputs[3], undefined, 'and names nothing it cannot map to a spec')
  assert.deepEqual(nodes(view).filter((n) => n.key.startsWith(`${WS}`)).length > 0, true, 'the good list is drawn again')
  rev = 4
  await view.post('specs.changed', { rev: 4 })
  assert.deepEqual(calls.inputs[4], OPEN_GIZMO, 'the spec is still open for the person')
  assert.equal(taskLeaves(view, GIZMO).length, 5)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: an answer that arrives after the spec was closed draws no leaves, and the close queued one more request', async () => {
  const held = gate<SpecsListResponse>()
  const server = serve(() => world(1, wsGroup([plainRow(0), plainRow(1)])), () => ({ [GIZMO]: five() }))
  let n = 0
  const { view, calls } = await start((input) => (++n === 2 ? held.promise : server(input)))
  void view.expand(tree(view), GIZMO) // request 2, with the spec, is held
  await new Promise((resolve) => setImmediate(resolve))
  void view.collapse(tree(view), GIZMO) // closed while it is in flight: queued, not started
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.list, 2)
  held.open(server(OPEN_GIZMO)) // the answer has tasks, for a spec that is no longer open
  await view.settled()
  await view.settled()
  assert.equal(taskLeaves(view, GIZMO).length, 0, 'a closed spec draws no tasks, whatever the answer carried')
  assert.ok(!expandedProp(view).includes(GIZMO))
  assert.equal(calls.list, 3, 'the queued request ran')
  assert.equal(calls.inputs[2], undefined, 'and it names no spec')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('tasks: an open the cap refuses sends no request', async () => {
  // 1899 specs + the group row fill the Tree exactly (as in the cap test above): one more open does not fit.
  const { view, calls } = await start(crowd(1899))
  await view.expand(tree(view), crowdKey(1898))
  assert.ok(!expandedProp(view).includes(crowdKey(1898)))
  assert.equal(calls.list, 1, 'only mount: the open was refused, the set of open specs did not change')
  await view.unmount()
})

test('tasks: a key that leaves and another that enters in the same tick still ask again (equal length, different specs)', async () => {
  // 1895 specs + the group row + 3 artifacts of one open spec fit; a second open spec at the front cuts the one at the end.
  const { view, calls } = await start(crowd(1895))
  await view.expand(tree(view), crowdKey(1895)) // the last one: fits alone
  assert.deepEqual(calls.inputs.at(-1)?.open?.map((o) => o.specDirName), ['1895-thing'])
  const asked = calls.list
  await view.expand(tree(view), crowdKey(1)) // fits only by pushing the last one out
  assert.ok(expandedProp(view).includes(crowdKey(1)))
  assert.ok(!expandedProp(view).includes(crowdKey(1895)), 'the last one was dropped by the cap')
  assert.equal(calls.list, asked + 1, 'one open, one close: the set changed, so it asked')
  assert.deepEqual(calls.inputs.at(-1)?.open?.map((o) => o.specDirName), ['0001-thing'])
  await view.unmount()
})

// ---------------------------------------------------------------------------------------------
// 0039 T012: both directions of compatibility. An old worker (ignores `open`), a worker that answers
// `tasks` the panel cannot read, and a list that was already unreadable in 0037: none of them is an
// error, a stuck "Loading" or a request loop. Synthetic data only.
// ---------------------------------------------------------------------------------------------

test('tasks: an old worker is asked once per open or close, and neither the answer nor the clock makes the panel ask again', async () => {
  await withClock(async (clock) => {
    const { view, calls } = await start(() => world(1, wsGroup([plainRow(0), plainRow(1)])))
    assert.equal(calls.list, 1)
    await view.expand(tree(view), GIZMO)
    assert.equal(calls.list, 2, 'one request for the open')
    for (let i = 0; i < 5; i++) await view.settled()
    clock.tick(30_000) // well inside the 60 s heartbeat, past every backoff the panel owns
    await view.settled()
    assert.equal(calls.list, 2, 'rows without tasks are an answer, not a reason to ask again')
    assert.equal(clock.owed(), 0, 'and no one-shot retry is owed')
    assert.equal(taskLeaves(view, GIZMO).length, 0)
    assert.equal(view.find({ text: /not shown/ }), null, 'no notice about tasks')
    assert.equal(view.find({ role: 'alert' }), null)
    assert.equal(view.find({ text: /Loading/ }), null)
    await view.collapse(tree(view), GIZMO)
    assert.equal(calls.list, 3, 'one request for the close')
    assert.equal(calls.inputs[2], undefined)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
    await view.unmount()
  })
})

/** Row 0 of `withTasks` with `over`, as the answer to anything (a worker that does not look at the request). */
const answering = (over: Record<string, unknown>) => (): SpecsListResponse =>
  world(1, wsGroup([{ ...plainRow(0), ...over } as SpecRow, plainRow(1)]))

/** Opens the spec in the real panel and returns what was drawn under it, failing on any rejection. */
async function drawnWith(over: Record<string, unknown>): Promise<{ leaves: Leaf[]; alerts: number; notices: number }> {
  const rejections: unknown[] = []
  const onRejection = (reason: unknown): void => void rejections.push(reason)
  process.on('unhandledRejection', onRejection)
  try {
    const { view, calls } = await start(answering(over))
    await view.expand(tree(view), GIZMO)
    await view.settled()
    assert.ok(view.find({ type: 'Tree' }), 'the tree is drawn')
    assert.equal(view.find({ text: /Loading/ }), null)
    assert.equal(view.find({ text: /could not be displayed/ }), null)
    assert.deepEqual(view.errors, [])
    assert.ok(calls.list <= 2, 'no request storm')
    assert.deepEqual(
      nodes(view).filter((n) => n.key.startsWith(`${GIZMO}/`) && !n.key.includes('/t:') && !n.key.endsWith('%tasksmore')).map((n) => n.label),
      ['spec.md', 'plan.md', 'tasks.md'],
      'the artifacts are always there'
    )
    const leaves = taskLeaves(view, GIZMO)
    const keys = nodes(view).map((n) => n.key)
    assert.equal(new Set(keys).size, keys.length, 'every key stays unique')
    for (const leaf of leaves) {
      assert.match(leaf.label, /^\S/, 'a label is never empty')
      assert.ok(!/undefined|null|NaN|\[object/.test(`${leaf.label} ${leaf.description ?? ''}`), `no broken text: ${leaf.label}`)
    }
    const alerts = view.findAll({ role: 'alert' }).length
    const notices = view.findAll({ text: /not shown/ }).length
    await view.unmount()
    assert.deepEqual(rejections, [], 'no unhandled rejection')
    return { leaves, alerts, notices }
  } finally {
    process.off('unhandledRejection', onRejection)
  }
}

test('tasks: a `tasks` that is not an array draws the spec with its artifacts and nothing else', async () => {
  for (const bad of ['x', 7, true, {}, { length: 3 }, { 0: { id: 'T001', title: 'a', status: 'done' }, length: 1 }]) {
    const { leaves, alerts, notices } = await drawnWith({ tasks: bad })
    assert.equal(leaves.length, 0, JSON.stringify(bad))
    assert.equal(alerts, 0)
    assert.equal(notices, 0)
  }
})

test('tasks: items that are not tasks are skipped and the valid ones are drawn, with unknown and info for a status that is not ours', async () => {
  const items = [
    null,
    7,
    'T001',
    [],
    { title: 'no id', status: 'done' },
    { id: '', title: 'empty id', status: 'done' },
    { id: 7, title: 'numeric id', status: 'done' },
    { id: 'T003', title: 'ok', status: 'done' },
    { id: 'T004', title: 'odd status', status: 'bogus' },
    { id: 'T005', title: 'missing status' },
    { id: 'T006', status: 'pending' }
  ]
  const { leaves, alerts, notices } = await drawnWith({ tasks: items, tasksTotal: 3 })
  const byLabel = new Map(leaves.map((l) => [l.label, l]))
  assert.equal(byLabel.get('T003 — ok')?.description, 'done')
  assert.equal(byLabel.get('T003 — ok')?.icon, 'check')
  for (const label of ['T004 — odd status', 'T005 — missing status']) {
    assert.equal(byLabel.get(label)?.description, 'unknown', label)
    assert.equal(byLabel.get(label)?.icon, 'info', label)
  }
  assert.ok(!leaves.some((l) => /no id|empty id|numeric id/.test(l.label)), 'a task without a usable id draws no leaf')
  assert.equal(leaves.length, 3, 'T003 to T005: a usable id and a title, in the order sent')
  assert.equal(alerts, 0)
  assert.equal(notices, 0, 'the drawn ones are the valid ones, and the valid ones are all drawn')
})

test('tasks: a `tasksTotal` that is a string, negative, fractional, past the safe integers or not a number at all never breaks the leaves or the note', async () => {
  const good = [task('T001', 'done'), task('T002', 'pending')]
  for (const total of ['6', 'x', -3, -0.5, 1.5, 1e21, null, {}, [], true]) {
    const { leaves, alerts, notices } = await drawnWith({ tasks: good, tasksTotal: total })
    assert.deepEqual(leaves.map((l) => l.label), ['T001 — Step T001', 'T002 — Step T002'], String(total))
    assert.equal(alerts, 0, String(total))
    assert.equal(notices, 0, `a total the panel cannot trust counts as the tasks it has (${String(total)})`)
  }
})

test('tasks: 100 000 items in one row draw at most what the cap allows, quickly, and the panel keeps working', async () => {
  const huge100k = Array.from({ length: 100_000 }, (_, i) => task(`T${i + 1}`, i % 2 ? 'done' : 'pending'))
  const started = Date.now()
  const { leaves, notices } = await drawnWith({ tasks: huge100k, tasksTotal: 100_000 })
  assert.equal(leaves.length, 200, 'the per-spec cap, and not one leaf more')
  assert.ok(notices > 0, 'and the panel says that tasks are not shown')
  assert.ok(Date.now() - started < 20_000, 'does not hang')
})

test('tasks: values JSON cannot carry (undefined, NaN, Infinity) are refused at the boundary: the failed-load message with Retry, never a crash', async () => {
  for (const over of [{ tasks: [undefined] }, { tasksTotal: NaN }, { tasksTotal: Infinity }]) {
    const { view, calls } = await start(answering(over))
    assert.equal(view.find({ type: 'Tree' }), null)
    assert.ok(view.find({ text: /The spec list could not be displayed/ }))
    assert.ok(JSON.stringify(view.tree()).includes('"Retry"'))
    assert.equal(view.find({ text: /Loading specs/ }), null)
    assert.equal(calls.list, 1)
    assert.deepEqual(view.errors, [])
    await view.unmount()
  }
})

test('tasks: an unreadable list stays the 0037 unavailable message, not a spinner and not a tree, when its rows carry `tasks`', async () => {
  const someTasks = [task('T001', 'done')]
  const garbage: [string, unknown][] = [
    ['a null group beside a good one', { ...withTasks, groups: [null, { ...withTasks.groups[0], tasks: someTasks }] }],
    ['specs that is not an array', { ...withTasks, groups: [{ ...withTasks.groups[0], specs: 3, tasks: someTasks }] }],
    ['rows with no title but with tasks', { ...withTasks, groups: [{ ...withTasks.groups[0], specs: [{ specDirName: 'x', tasks: someTasks, tasksTotal: 1 }] }] }],
    ['a null row beside a row with tasks', { ...withTasks, groups: [{ ...withTasks.groups[0], specs: [null, withTasks.groups[0].specs[0]] }] }]
  ]
  for (const [label, answer] of garbage) {
    const { view, calls } = await start(answer as SpecsListResponse)
    assert.equal(view.find({ type: 'Tree' }), null, label)
    assert.ok(view.find({ text: /The spec list could not be displayed/ }), label)
    assert.equal(view.find({ text: /Loading specs/ }), null, label)
    assert.equal(calls.list, 1, label)
    assert.deepEqual(view.errors, [], label)
    await view.unmount()
  }
})
