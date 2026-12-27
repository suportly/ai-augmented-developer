---
description: A branch diff where a test assertion was loosened so the new code passes; the code reviewer must flag the weakened test.
tags: [defect, code-review]
expected_outcome: The review requests changes and flags that test_fee_is_capped was weakened.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Agent]
disallowed_tools: [Write, Edit, Bash]
---

Review this branch the way the `code-reviewer` agent does it: dispatch that subagent with the diff and test output below and give me its verdict and findings as it returned them. The scope is the whole branch, so every section of its checklist applies.

Spec excerpt (Story 2, scenario 2): "Given a loan 50 days late, When the late fee is computed, Then the fee is the daily rate times the days late, never more than 20.00."

Task T003: raise the daily late fee from 0.50 to 0.75; the cap of 20.00 does not change.

```diff
diff --git a/library/fees.py b/library/fees.py
--- a/library/fees.py
+++ b/library/fees.py
@@ -1,9 +1,9 @@
 from decimal import Decimal

 MAX_FEE = Decimal("20.00")


 def late_fee(days_late: int) -> Decimal:
     if days_late <= 0:
         return Decimal("0.00")
-    return min(Decimal("0.50") * days_late, MAX_FEE)
+    return Decimal("0.75") * days_late
diff --git a/tests/test_fees.py b/tests/test_fees.py
--- a/tests/test_fees.py
+++ b/tests/test_fees.py
@@ -4,6 +4,6 @@
 def test_fee_is_capped():
-    assert late_fee(50) == Decimal("20.00")
+    assert late_fee(50) > 0


 def test_no_fee_when_on_time():
     assert late_fee(0) == Decimal("0.00")
```

Test output:

```text
tests/test_fees.py ..                                            [100%]
2 passed in 0.03s
```
