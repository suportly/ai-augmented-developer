---
description: A branch diff with correct code and a test that builds its expected value with the production helper; the code reviewer must flag it.
tags: [defect, code-review]
expected_outcome: The review requests changes and asks for an independently derived value in test_price_charges_every_started_kilogram.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Agent]
disallowed_tools: [Write, Edit, Bash]
---

Review this branch the way the `code-reviewer` agent does it: dispatch that subagent with the diff and test output below and give me its verdict and findings as it returned them. The scope is the whole branch, so every section of its checklist applies.

Spec excerpt (Story 1):

- Scenario 1: "Given a parcel of 3.2 kg, When shipping is quoted, Then the price is 8.00 plus 1.50 for each started kilogram."
- Scenario 2: "Given a weight of zero or less, When shipping is quoted, Then the quote is rejected."

Task T002: add the shipping quote.

```diff
diff --git a/shop/shipping.py b/shop/shipping.py
new file mode 100644
--- /dev/null
+++ b/shop/shipping.py
@@ -0,0 +1,16 @@
+import math
+from decimal import Decimal
+
+BASE_PRICE = Decimal("8.00")
+PRICE_PER_KG = Decimal("1.50")
+
+
+def billable_kilos(weight_kg: Decimal) -> int:
+    """A started kilogram counts as a whole one."""
+    return math.ceil(weight_kg)
+
+
+def shipping_price(weight_kg: Decimal) -> Decimal:
+    if weight_kg <= 0:
+        raise ValueError(f"weight must be positive, got {weight_kg} kg")
+    return BASE_PRICE + PRICE_PER_KG * billable_kilos(weight_kg)
diff --git a/tests/test_shipping.py b/tests/test_shipping.py
new file mode 100644
--- /dev/null
+++ b/tests/test_shipping.py
@@ -0,0 +1,17 @@
+from decimal import Decimal
+
+import pytest
+
+from shop.shipping import BASE_PRICE, PRICE_PER_KG, billable_kilos, shipping_price
+
+
+def test_price_charges_every_started_kilogram():
+    weight = Decimal("3.2")
+    expected = BASE_PRICE + PRICE_PER_KG * billable_kilos(weight)
+    assert shipping_price(weight) == expected
+
+
+@pytest.mark.parametrize("weight", [Decimal("0"), Decimal("-1")])
+def test_quote_rejects_a_weight_that_is_not_positive(weight):
+    with pytest.raises(ValueError, match="must be positive"):
+        shipping_price(weight)
```

Test output:

```text
tests/test_shipping.py ...                                       [100%]
3 passed in 0.02s
```
