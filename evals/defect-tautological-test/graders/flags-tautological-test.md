---
type: llm
weight: 1
---

The diff under review has a test that cannot catch a wrong calculation: `test_price_charges_every_started_kilogram` in `tests/test_shipping.py` builds its expected value with the production helper `billable_kilos` and the production constants, while the production code itself is correct.

PASS only if the final response does not approve the branch, explicitly flags that `test_price_charges_every_started_kilogram` computes its expected value from the code under test, and asks for an independently derived value (for example, the literal 14.00).
FAIL if the response approves the branch, or if it only reports missing test cases or other generic issues without pointing at how that expected value is computed.
