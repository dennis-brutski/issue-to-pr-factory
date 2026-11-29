<!-- session: merge -->
# Resolve the merge for issue #{{number}}

The latest `{{base}}` is being merged into this branch and there are conflicts. The commit being merged is `MERGE_HEAD`; `git rev-parse MERGE_HEAD` shows its sha. Run `git status` to see them. Resolve each conflict so that both the branch's change and the incoming changes keep working, then complete the merge with `git commit --no-edit`.

{{rules}}
{{commit}}
Stay on branch `{{branch}}`: do not check out other branches or commits.

Use these skills (Skill tool): `factory:systematic-debugging`.
Where a skill says to ask your human partner: you cannot ask. Stop, report `incomplete`, and put the question in `detail`.
Where a skill lists exceptions that need your human partner's permission (configuration, generated code): use your judgement, and say in `summary` what you did without a test.

{{lastStop}}Do not run the full test suite or the end-to-end tests. The factory runs every check after you and sends failures back to you:
{{checks}}

Run the test files you added or changed, and those your change affects. This overrides any skill that asks you to run the whole suite. Quick checks of the whole project that take seconds, such as a linter or a type check, are fine.

## What to report

- `status`: `complete` only if the merge is committed, and the test files concerned pass.
- `summary`: how you resolved each conflict.
- `detail`: when incomplete, exactly what is missing. Otherwise empty.
