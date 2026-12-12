// Runs with `orca plugin test` (Node, no Orca window): the panel mounts on Orca's own runtime and the
// kit presses real Tree items, so a press reaches `plugin.request` as it does in Orca. `orca plugin
// check` cannot do this (it only renders). Synthetic data from panel.check.ts; never loaded by Orca.
import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import type { TestPanel } from 'orca/testing'
import * as panel from './panel'
import { empty, huge, list, remote } from './panelFixtures'
import type { ArtifactOpenRequest, SpecsListResponse } from './protocol'

type Calls = { list: number; open: ArtifactOpenRequest[] }

async function start(
  snapshot: SpecsListResponse | (() => SpecsListResponse),
  open: (input: ArtifactOpenRequest) => unknown = () => ({ opened: true })
): Promise<{ view: TestPanel; calls: Calls }> {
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
  return { view, calls }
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
