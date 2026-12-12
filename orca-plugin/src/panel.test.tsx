// Runs with `orca plugin test` (Node, no Orca window): the panel mounts on Orca's own runtime and the
// kit presses real Tree items, so a press reaches `plugin.request` as it does in Orca. `orca plugin
// check` cannot do this (it only renders). Synthetic data from panel.check.ts; never loaded by Orca.
import { mock } from 'node:test'
import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import type { TestPanel } from 'orca/testing'
import * as panel from './panel'
import { timers } from './panelTimers'
import { empty, huge, list, remote } from './panelFixtures'
import type { ArtifactOpenRequest, SpecsListResponse } from './protocol'

type Calls = { list: number; open: ArtifactOpenRequest[] }

async function start(
  snapshot: SpecsListResponse | (() => SpecsListResponse | Promise<SpecsListResponse>),
  open: (input: ArtifactOpenRequest) => unknown = () => ({ opened: true })
): Promise<{ view: TestPanel; calls: Calls; host: ReturnType<typeof mockHost> }> {
  const calls: Calls = { list: 0, open: [] }
  const host = mockHost({
    requests: {
      'specs.list': () => {
        calls.list++
        return typeof snapshot === 'function' ? snapshot() : snapshot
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
  const answers = [at(1), gone, at(3)]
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
  assert.equal(calls.list, 1)
  current = at(2) // the file (and its spec) really is gone
  await view.activateItem(tree(view), `${spec}/spec`)
  assert.ok(view.find({ text: 'That file no longer exists' }))
  assert.equal(calls.list, 2, 'the list was asked for again')
  assert.ok(!labels(view).includes('0004 — Gizmo'), 'and the stale row is gone')
  assert.ok(view.find({ type: 'Tree' }))
  await view.unmount()
})

test('open-error: an invalid spec also refreshes the list', async () => {
  const { view, calls } = await start(list, () => ({ opened: false, reason: 'invalid' }))
  await view.expand(tree(view), SPEC)
  await view.activateItem(tree(view), `${SPEC}/spec`)
  assert.ok(view.find({ text: 'That spec is no longer in the list' }))
  assert.equal(calls.list, 2)
  await view.unmount()
})

test('open-error: a host failure or a failed request shows its message but does not refetch (the list is not the problem)', async () => {
  const host = await start(list, () => ({ opened: false, reason: 'host' }))
  await host.view.expand(tree(host.view), SPEC)
  await host.view.activateItem(tree(host.view), `${SPEC}/spec`)
  assert.ok(host.view.find({ text: 'Orca could not open the file' }))
  assert.equal(host.calls.list, 1)
  await host.view.unmount()
  const failing = await start(list, () => {
    throw hostError('timeout')
  })
  await failing.view.expand(tree(failing.view), SPEC)
  await failing.view.activateItem(tree(failing.view), `${SPEC}/spec`)
  assert.ok(failing.view.find({ text: 'The file could not be opened' }))
  assert.equal(failing.calls.list, 1)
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
  assert.deepEqual(sent.map((c) => c.name), ['specs.list', 'artifact.open'])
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
