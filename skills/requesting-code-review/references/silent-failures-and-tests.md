# Silent failures and tests that cannot fail

Read this when the diff has error handling or new or changed tests.

## Silent failure

An error is caught and dropped, or turned into an empty or default value, with
no log and no propagation:

```text
try: items = load()
on error: items = []        # the caller sees "no items", not "load failed"
```

Also check ignored error returns and empty handlers. The blocking finding cites
the file, the line and the effect for the caller.

## Not a silent failure

- A default the spec asks for. Name the spec line.
- An expected error that is handled and reported to the caller or the user.
- A fallback that logs the error with enough context to act on it.

## Test that cannot fail

The expected value comes from the code under test, so both sides move together:

```text
expected = total(order)
assert total(order) == expected
```

Blocking: the test calls the production code, helper or constant to build the
expected value, or asserts what its own mock of the unit under test returns. Ask
for a value derived independently, such as a literal taken from the spec, a hand
calculation or a second method.

A copied production formula is weak because it copies the bug: non-blocking, ask
for an independent value. Hand arithmetic over literals is fine.

Not this defect: a property test that a production change can still break, such
as round trip (`decode(encode(x)) == x`), idempotence, order invariance or
determinism.

An enum member or an exported error code used as the expected outcome is also fine:
it names the outcome, it does not compute it.

## Naming the mutation

For each new or changed test file, state one concrete production change -> the
test that fails. Example: "drop the tax line in `total` ->
`test_total_includes_tax` fails". If no such change exists, do not approve.
