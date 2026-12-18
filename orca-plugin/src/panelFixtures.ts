// Synthetic snapshots shared by `panel.check.ts` (orca plugin check / shot) and `panel.test.tsx`
// (orca plugin test). Neither is loaded by Orca itself; no real paths, titles or spec text.
import type { SpecRow, SpecsListResponse, TaskRow, WorktreeGroup } from './protocol'

function row(overrides: Partial<SpecRow> = {}): SpecRow {
  return {
    specDirName: '0001-widget',
    specId: '0001',
    title: 'Widget',
    status: 'approved',
    pipelineState: 'spec → plan → tasks',
    tasksDone: 0,
    tasksTotal: 0,
    openClarifications: 0,
    hasPlan: true,
    hasTasks: true,
    ...overrides
  }
}

function group(overrides: Partial<WorktreeGroup> = {}): WorktreeGroup {
  return { workspaceId: 'ws-main', name: 'demo', branch: 'main', current: false, remote: false, specs: [], ...overrides }
}

/** Two worktrees, three specs; the second worktree is in focus and holds the current feature. */
export const list: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: [
    group({
      workspaceId: 'ws-main',
      specs: [
        row({ specDirName: '0002-gadget', specId: '0002', title: 'Gadget', pipelineState: 'implementing', tasksDone: 3, tasksTotal: 5, openClarifications: 2 }),
        row({ specDirName: '0001-widget', specId: '0001', title: 'Widget', status: 'implemented', pipelineState: 'complete', tasksDone: 4, tasksTotal: 4 })
      ]
    }),
    group({
      workspaceId: 'ws-feature',
      name: 'demo-feature',
      branch: 'feature/0003-sprocket',
      current: true,
      specs: [
        row({ specDirName: '0003-sprocket', specId: '0003', title: 'Sprocket', status: 'draft', pipelineState: 'spec', hasPlan: false, hasTasks: false, current: true })
      ]
    })
  ]
}

export const empty: SpecsListResponse = { epoch: 'fixture-run', rev: 1, truncated: false, groups: [group({ current: true })] }

/** The worktree in focus is remote: nothing is read. */
export const remote: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: [group({ workspaceId: 'ws-remote', name: 'demo-remote', branch: 'main', current: true, remote: true })]
}

/** A remote worktree out of focus: the local one is listed, the remote one says it was not read. */
export const remoteOutOfFocus: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: [
    group({ workspaceId: 'ws-local', current: true, specs: [row()] }),
    group({ workspaceId: 'ws-remote', name: 'demo-remote', branch: 'main', remote: true })
  ]
}

export const truncated: SpecsListResponse = { ...list, truncated: true }

/** 3 worktrees x 800 specs: 2403 items, more than the Tree takes (2000), so the panel cuts and says so. */
export const huge: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: ['a', 'b', 'c'].map((id, gi) =>
    group({
      workspaceId: `ws-${id}`,
      name: `demo-${id}`,
      branch: `branch-${id}`,
      current: gi === 0,
      specs: Array.from({ length: 800 }, (_, i) => {
        const n = String(i + 1).padStart(4, '0')
        return row({ specDirName: `${n}-thing`, specId: n, title: `Thing ${n}` })
      })
    })
  )
}

/**
 * 3 worktrees x 800 specs with 200-character titles: 2403 items again, but here the BYTES are what
 * Orca would refuse (~1 MiB against its 512 KiB), so the panel must cut by size and still draw.
 */
export const hugeLongTitles: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: ['a', 'b', 'c'].map((id, gi) =>
    group({
      workspaceId: `ws-${id}`,
      name: `demo-${id}`,
      branch: `branch-${id}`,
      current: gi === 0,
      specs: Array.from({ length: 800 }, (_, i) => {
        const n = String(i + 1).padStart(4, '0')
        return row({ specDirName: `${n}-thing`, specId: n, title: `Thing ${n} ${'long title '.repeat(20)}`.slice(0, 200) })
      })
    })
  )
}

/** The first answer of a worker that was just (re)started: its `rev` is back at 0 under a new epoch. */
export const restarted: SpecsListResponse = { ...list, epoch: 'fixture-run-2', rev: 0 }

/**
 * One worktree, two specs: `0004-gizmo` was asked for through `open` (it carries `tasks`: the five
 * statuses, `done` twice, plus one `unknown`, counters 2/6) and `0005-cog` has no `tasks.md`.
 */
export const withTasks: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: [
    group({
      workspaceId: 'ws-tasks',
      name: 'demo-tasks',
      branch: 'main',
      current: true,
      specs: [
        row({
          specDirName: '0004-gizmo',
          specId: '0004',
          title: 'Gizmo',
          pipelineState: 'implementing',
          tasksDone: 2,
          tasksTotal: 6,
          tasks: [
            { id: 'T001', title: 'First step', status: 'done' },
            { id: 'T002', title: 'Second step', status: 'done' },
            { id: 'T003', title: 'Third step', status: 'in_progress' },
            { id: 'T004', title: 'Fourth step', status: 'blocked' },
            { id: 'T005', title: 'Fifth step', status: 'pending' },
            { id: 'T006', title: 'Sixth step', status: 'unknown' }
          ]
        }),
        row({ specDirName: '0005-cog', specId: '0005', title: 'Cog', status: 'draft', pipelineState: 'spec', hasPlan: false, hasTasks: false })
      ]
    })
  ]
}

/** A spec whose `tasks.md` has 300 tasks of which the worker sent 200: the panel says 100 are not shown. */
export const tasksClipped: SpecsListResponse = {
  epoch: 'fixture-run',
  rev: 1,
  truncated: false,
  groups: [
    group({
      workspaceId: 'ws-tasks',
      name: 'demo-tasks',
      branch: 'main',
      current: true,
      specs: [
        row({
          specDirName: '0006-long',
          specId: '0006',
          title: 'Long',
          pipelineState: 'implementing',
          tasksDone: 50,
          tasksTotal: 300,
          tasks: Array.from(
            { length: 200 },
            (_, i): TaskRow => ({ id: `T${String(i + 1).padStart(3, '0')}`, title: `Step ${i + 1}`, status: i < 50 ? 'done' : 'pending' })
          )
        })
      ]
    })
  ]
}
