// Scenarios for `orca plugin check` (and `orca plugin shot --scenario <name>`): the panel is rendered
// once per scenario against a stand-in host, with `specs.list` stubbed as `requests`. Never loaded by
// Orca itself; synthetic data only (no real paths, titles or spec text).
//
// `orca plugin check` only RENDERS: it cannot press anything (a scenario takes `events`, which are
// Orca events, not input). Pressing a leaf and the open-error path are covered by `panel.test.tsx`,
// which uses the same kit through `orca plugin test`.
import { defineCheck, hostError } from 'orca/testing'
import { empty, huge, list, remote, remoteOutOfFocus, truncated } from './panelFixtures'

export default defineCheck({
  list: { requests: { 'specs.list': list } },
  empty: { requests: { 'specs.list': empty } },
  remote: { requests: { 'specs.list': remote } },
  'remote out of focus': { requests: { 'specs.list': remoteOutOfFocus } },
  truncated: { requests: { 'specs.list': truncated } },
  huge: { requests: { 'specs.list': huge } },
  unavailable: {
    requests: {
      'specs.list': () => {
        throw hostError('unavailable')
      }
    }
  }
})
