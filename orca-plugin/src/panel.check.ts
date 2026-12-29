// Scenarios for `orca plugin check` (and `orca plugin shot --scenario <name>`): the panel is rendered
// once per scenario against a stand-in host, with `specs.list` stubbed as `requests`. Never loaded by
// Orca itself; synthetic data only (no real paths, titles or spec text).
//
// `orca plugin check` only RENDERS: it cannot press anything, and a scenario's `events` are ORCA events
// (`theme`, workspace and agent events), not the worker's posts: `specs.changed`, the heartbeat, the
// stale-answer guard and the open errors cannot be expressed here. They are covered by `panel.test.tsx`,
// which uses the same kit through `orca plugin test` (`post`, a pressed leaf, a fake clock). What is
// expressed here: an Orca event after the first draw leaves the list as it was, and the first answer of
// a restarted worker (`rev` back at 0, another `epoch`) is drawn like any other.
import { defineCheck, hostError } from 'orca/testing'
import { empty, huge, hugeLongTitles, list, remote, remoteOutOfFocus, restarted, tasksClipped, truncated, withTasks } from './panelFixtures'

export default defineCheck({
  list: { requests: { 'specs.list': list } },
  empty: { requests: { 'specs.list': empty } },
  remote: { requests: { 'specs.list': remote } },
  'remote out of focus': { requests: { 'specs.list': remoteOutOfFocus } },
  truncated: { requests: { 'specs.list': truncated } },
  'list after an Orca event': {
    requests: { 'specs.list': list },
    events: [{ event: 'theme', payload: { colorScheme: 'dark' } }]
  },
  'restarted worker': { requests: { 'specs.list': restarted } },
  // `orca plugin check` cannot open a spec (it only renders, and the open keys live in a memory atom), so
  // these two draw an answer that carries `tasks` with the specs closed: the rows, counters and no crash.
  // The leaves, icons and the cut note are asserted on the same fixtures in test/unit/panelCheck.spec.ts.
  tasks: { requests: { 'specs.list': withTasks } },
  'tasks clipped': { requests: { 'specs.list': tasksClipped } },
  huge: { requests: { 'specs.list': huge } },
  'huge long titles': { requests: { 'specs.list': hugeLongTitles } },
  unavailable: {
    requests: {
      'specs.list': () => {
        throw hostError('unavailable')
      }
    }
  }
})
