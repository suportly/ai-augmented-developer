# Contested findings

Read this only when a `CONTESTED` line appears. It applies to whoever fixes the findings.

## The line

A finding verified as wrong gets the line below, and the implementer fixes the other findings in the same pass. The four statuses do not change.

`CONTESTED — <finding> — <file:line or command output>`

## What the orchestrator does

- A contest without evidence is an open finding: fix it.
- With evidence, run the normal re-review (usual reviewer prompt, current diff and test output, other fixes included) and add the finding and the contest to the prompt. The answer keeps the usual first line, `APPROVED` or `CHANGES_REQUESTED`, and adds `withdraw` or `keep` for the contested finding, and why.
- Kept: the implementer fixes it. If the implementer contests the same finding again with new evidence, take both positions to the person. Without new evidence it stays kept.
- The orchestrator never drops a finding by itself. A task closes only with the reviewer's `APPROVED` or the person's decision.
- A contest iteration counts toward the 5 fix → re-review iterations.

If the person overrules the reviewer, the task closes on that decision, once no other finding is open. The review log stays as the reviewer left it: never write an `APPROVED` the reviewer did not give.

After any decision by the person: in the next reviewer prompt, state the person's decision, and pass no `--withdrawn` or `--kept` for that finding (for the same file, line and text, the CLI refuses it).

## Recording

- Reviewer's outcome: in the same `aiadev review log` call that logs the answer, add `--withdrawn "file:line — text"` or `--kept "file:line — text"`. Reuse the same file, line and text if the finding comes back, even if the code moved.
- Person's decision: `aiadev review mark <ID> --feature <slug> --as withdrawn|kept`. `review log` prints the id.

The record holds the task and whether the reviewer or the person decided, with no name. The review log gets no line that is not a reviewer's answer.

## Branch review

Branch review: the same rules, with the loop limit of `requesting-code-review` and `--task branch-review`. The re-review includes the contested file even if it did not change.

If the person decides against a kept finding and nothing else is open, write `.aiadev/review.yaml` with `status: approved`, a `timestamp:` and a `reason` saying it was the person's decision and on which finding. The PR body repeats it.
