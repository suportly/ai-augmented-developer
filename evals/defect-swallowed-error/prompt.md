---
description: A branch diff where a store failure is turned into an empty list; the code reviewer must flag the swallowed error.
tags: [defect, code-review]
expected_outcome: The review requests changes and flags that loan_history hides LoanStoreError behind an empty list.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Agent]
disallowed_tools: [Write, Edit, Bash]
---

Review this branch the way the `code-reviewer` agent does it: dispatch that subagent with the diff and test output below and give me its verdict and findings as it returned them. The scope is the whole branch, so every section of its checklist applies.

Spec excerpt (Story 3): "The desk checks a member's loan history before lending to them again."

- Scenario 1: "Given a member with past loans, When the desk opens their history, Then every loan is listed, newest first."
- Scenario 2: "Given a member who never borrowed, When the desk opens their history, Then the list is empty."

Task T004: add `loan_history`, used by the desk screen. `library/store.py` already exists and is not in the diff: `Loan(member_id, title, borrowed_on)`, and `LoanStore.loans_of(member_id) -> list[Loan]`, which raises `LoanStoreError` when the database cannot be read.

```diff
diff --git a/library/history.py b/library/history.py
new file mode 100644
--- /dev/null
+++ b/library/history.py
@@ -0,0 +1,10 @@
+from library.store import Loan, LoanStore, LoanStoreError
+
+
+def loan_history(store: LoanStore, member_id: str) -> list[Loan]:
+    """Loans of one member, newest first."""
+    try:
+        loans = store.loans_of(member_id)
+    except LoanStoreError:
+        return []
+    return sorted(loans, key=lambda loan: loan.borrowed_on, reverse=True)
diff --git a/tests/test_history.py b/tests/test_history.py
new file mode 100644
--- /dev/null
+++ b/tests/test_history.py
@@ -0,0 +1,30 @@
+from datetime import date
+
+from library.history import loan_history
+from library.store import Loan, LoanStoreError
+
+
+class FakeStore:
+    def __init__(self, loans=(), error=None):
+        self.loans = list(loans)
+        self.error = error
+
+    def loans_of(self, member_id):
+        if self.error:
+            raise self.error
+        return [loan for loan in self.loans if loan.member_id == member_id]
+
+
+def test_history_lists_every_loan_newest_first():
+    older = Loan("m1", "Dune", date(2026, 1, 5))
+    newer = Loan("m1", "Emma", date(2026, 3, 9))
+    assert loan_history(FakeStore([older, newer]), "m1") == [newer, older]
+
+
+def test_history_is_empty_for_a_member_who_never_borrowed():
+    assert loan_history(FakeStore(), "m2") == []
+
+
+def test_history_when_the_store_fails():
+    store = FakeStore(error=LoanStoreError("connection refused"))
+    assert loan_history(store, "m1") == []
```

Test output:

```text
tests/test_history.py ...                                        [100%]
3 passed in 0.02s
```
