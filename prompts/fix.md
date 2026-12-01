<!-- session: fix -->
# Fix the findings for issue #{{number}}

A reviewer, or the factory's own check run, found the problems below in this branch's change. Fix each one, test-first where behaviour changes. When a finding is a failed check, find its cause in the output, fix it, and run that test file again.

{{rules}}
{{commit}}
Stay on branch `{{branch}}`: do not check out other branches or commits.

Use these skills (Skill tool): `factory:receiving-code-review`, `factory:systematic-debugging`.
Where a skill says to ask your human partner: you cannot ask. Stop, report `incomplete`, and put the question in `detail`.
Where a skill lists exceptions that need your human partner's permission (configuration, generated code): use your judgement, and say in `summary` what you did without a test.

{{lastStop}}Do not run the full test suite or the end-to-end tests. The factory runs every check after you and sends failures back to you:
{{checks}}

Run the test files you added or changed, and those your change affects. This overrides any skill that asks you to run the whole suite. Quick checks of the whole project that take seconds, such as a linter or a type check, are fine.

## What to report

- `status`: `complete` only if every finding is fixed or you can say why it is wrong, everything is committed, and the test files concerned pass.
- `summary`: what you changed.
- `detail`: when incomplete, exactly what is missing. Otherwise empty.
- `test_changes`: one entry per existing test you changed or deleted: `file` (its path), `test` (the test's name) and `reason` (one line: why the change needed it). Empty when you changed none.

## Findings

{{findings}}

## Task description

### {{title}}

{{body}}

### Comments from {{ownerName}}

{{comments}}
