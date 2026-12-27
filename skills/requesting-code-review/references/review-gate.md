# Reviewer re-dispatch gate

For `code-reviewer`, `spec-document-reviewer`, `plan-document-reviewer`. Run after every
reviewer response: per task in `implement`, per pass in `requesting-code-review`.

1. **Detect.** First line `APPROVED` needs a `### Why no issues` H3 with ≥ 3 bullets
   `<file:line> — <verification>`; else the block is missing.
2. **Log** every verdict into `.review-log.jsonl`:
   `aiadev review log --feature <slug> --task <TID|branch-review> --verdict APPROVED|CHANGES_REQUESTED [--why-block]`.
   It writes `timestamp`, `verdict`, `has_why_no_issues_block`,
   `"reviewer": "code-reviewer"`, `"task_id": <TID>` or `branch-review`.
   A document reviewer's `ISSUES_FOUND` is logged as `CHANGES_REQUESTED`, with
   `--task doc-review --reviewer <name>`.
   On any `review log` call, for each non-blocking finding
   left unfixed add `--defer "file:line — text"` (never defer security findings), and for one fixed later,
   `--fixed F001` once its fix is approved.
3. **Non-trivial?** (cl-5) `git diff --shortstat --ignore-blank-lines` (task diff, or
   `<base>...HEAD` for a branch review, base = `git merge-base HEAD main`, never the empty working tree)
   > 10 LOC without `.md`, `.json`, `.lock`, `.toml`, `docs/`. Creating
   `specs/<branch>/{spec,plan}.md` is ALWAYS non-trivial.
   `aiadev.review_log.is_non_trivial_change` implements it; see
   `aiadev preflight requesting-code-review`.
4. **Trivial exception.** A trivial change needs no block: accept `APPROVED` silently, no re-dispatch.
5. **Re-dispatch.** Non-trivial `APPROVED` without block: dispatch the SAME reviewer
   with adversarial framing: "You approved without justifying.
   Assume there is at least one bug and either show it OR justify the absence by
   category (security, performance, spec compliance, tests, complexity)."
6. **Hard limit: 2 re-dispatches per reviewer** (per task, or review pass). On the
   third attempt accept the verdict and proceed; on that verdict's step 2 call, add
   `--note "WARNING: reviewer exhausted re-dispatch budget without justification"`.
