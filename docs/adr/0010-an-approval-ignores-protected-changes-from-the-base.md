# 10. A setup approval ignores protected changes the base brings in

Date: 2026-11-28 · Status: accepted · Replaces one point of [ADR 0007](0007-owner-may-approve-setup-for-one-commit.md)

## Context

ADR 0007 lets the owner approve setup for one commit that changes protected files, and held the approval only while the diff from the approved commit to HEAD, limited to protected files and folders, was empty. That diff also holds what the base merge brings in, so a protected change on the base counted as if the branch made it. In #261 Dennis approved 342474a, where the branch changes `lib/agent.mjs`. Then #274 changed five `prompts/*.md` files on `main`, the factory merged `main` into the branch, and the next run stopped before setup again and asked for a new approval, though `lib/agent.mjs` had not moved since the approval.

## Decision

- An approval holds while the protected paths the branch still changes against the base (the three-dot diff against the base) are exactly as in the approved commit.
- Protected changes the base brought in, to paths the branch does not change, no longer count: they are reviewed work already on the base.
- A new approval is still needed when a protected file the branch changes differs from the approved commit: an edit by the branch, a base merge that changes a file the branch also changes, a protected file added after the approval, or a rename (the old path counts as well as the new one).
- Everything else in ADR 0007 stays: who may approve, where approvals are read, the stop text, and draft pull requests for protected changes.

## Consequences

The owner approves again only when a protected file the branch changes moves, not each time the base moves. A protected change on the base reaches setup without a new approval, because it was reviewed and merged there first.
