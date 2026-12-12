// Skeleton panel (T024). The real screen (specs tree, worktree groups, refresh) arrives in T027.
// No build step: Orca transpiles this file when the panel loads, and only `orca` may be imported.
import { EmptyState } from 'orca'

export default function Panel() {
  return <EmptyState title="Loading specs…" />
}
