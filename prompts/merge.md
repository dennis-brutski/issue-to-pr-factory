<!-- session: merge -->
# Resolve the merge for issue #{{number}}

The latest `{{base}}` is being merged into this branch and there are conflicts. The commit being merged is `MERGE_HEAD`; `git rev-parse MERGE_HEAD` shows its sha. Run `git status` to see them. Resolve each conflict so that both the branch's change and the incoming changes keep working, then complete the merge with `git commit --no-edit`.

{{rules}}
{{commit}}
Stay on branch `{{branch}}`: do not check out other branches or commits.

Use these skills (Skill tool): `factory:verification-before-completion`.
Where a skill says to ask your human partner: you cannot ask. Stop, report `incomplete`, and put the question in `detail`.
Where a skill lists exceptions that need your human partner's permission (configuration, generated code): use your judgement, and say in `summary` what you did without a test.

{{lastStop}}While you work, run only the test files concerned. Run these checks once, at the end, before you report `complete`; all must pass:
{{checks}}

## What to report

- `status`: `complete` only if the merge is committed and both test commands pass.
- `summary`: how you resolved each conflict.
- `detail`: when incomplete, exactly what is missing. Otherwise empty.
