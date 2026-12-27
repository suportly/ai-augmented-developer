# Impacted subsystems (optional — graph provider)

When a knowledge-graph provider is configured (spec 0017), append an **Impacted subsystems** section
to the reviewer prompt: query its `impact` operation for the changed files and list the subsystems
they touch, citing each edge as `path:symbol` with its confidence label per `rules/graph-facts.md`.
**Graceful degradation:** provider absent or unavailable → omit the section, never an error.
