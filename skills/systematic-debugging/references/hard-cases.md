# Hard cases

Read only the section that matches the bug.

## Invalid value far from its origin

Walk the call chain back from where the value fails to whoever produced it,
and log the value and the caller at each boundary. Keep walking back while
the value is still wrong:

```text
step = the failure
while an input of step is already wrong:
    step = whoever produced that input
origin = step
```

The origin is the step whose inputs are correct and whose output is wrong:
the farthest wrong one from the failure. Fix at the origin. Add a check at
the boundary only as an extra, never as the fix.

Redact secrets and personal data in those logs, and remove the
instrumentation before committing.

## Flaky test with a fixed wait

First run the test in a loop until it fails, so you can reproduce it, and cap
it by number of runs or time. Not reproduced within the cap: say so and don't
claim a fix. Then replace the wait: poll the condition with a time limit.

```text
deadline = now + limit
until condition():
    if now > deadline:
        fail("waited <limit> for <what>; last state: <state>")
    pause briefly
```

The error says what was awaited and the last state seen. When a fixed wait
is legitimate (testing time itself), say why in a comment.

After the fix, run the same loop again: one passing run proves little.

## Test that leaves files or state behind

Works with any runner that accepts a list of tests. Work in a copy and reset
by making a fresh one: never `git checkout`, `git clean` or `git restore` on
the user's working tree, and never delete files you don't recognise.

First name the specific leftover (file, record, setting) and confirm the full
run reproduces it. Caches and logs change on every run, so check each half for
that item only.

A fresh copy does not reset state outside it (database records, user or global
settings, temporary or home directories). When the leftover lives outside the
copy, use a disposable database or config, a new one for each run, never the
person's real one.

```text
suspects = all tests, in their usual order
while suspects has more than one test:
    confirm the leftover is absent, else stop
    run the first half in a fresh copy
    leftover there: suspects = first half; continue
    confirm the leftover is absent, else stop
    run the second half in a fresh copy
    leftover there: suspects = second half; continue
    stop: combination
```

If neither half reproduces it, it takes a combination (order dependence): keep
the order and shrink the list from the ends while the leftover still appears,
then try removing each remaining test, one at a time.

Fix by cleaning up in that test, or in the one of the combination that creates
the leftover.
