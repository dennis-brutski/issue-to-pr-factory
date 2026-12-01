<!-- session: implement -->
# Implement issue #{{number}}

{{rules}}
{{commit}}
Stay on branch `{{branch}}`: do not check out other branches or commits.

Use these skills (Skill tool): `factory:test-driven-development`.
Where a skill says to ask your human partner: you cannot ask. Stop, report `incomplete`, and put the question in `detail`.
Where a skill lists exceptions that need your human partner's permission (configuration, generated code): use your judgement, and say in `summary` what you did without a test.

{{lastStop}}## How to work

1. Read the issue and the code it concerns. Write yourself a short plan.
2. Work test-first, as `factory:test-driven-development` says.
3. Run the test files you added or changed, and those your change affects. This overrides any skill that asks you to run the whole suite. Quick checks of the whole project that take seconds, such as a linter or a type check, are fine.

Do not run the full test suite or the end-to-end tests. The factory runs every check after you and sends failures back to you:
{{checks}}

## What to report

- `status`: `complete` only if the issue is fully implemented, committed, and the test files concerned pass. Otherwise `incomplete`.
- `summary`: what you changed, for the pull request description. Markdown, under 200 words.
- `detail`: when incomplete, exactly what is missing and why. Otherwise empty.
- `test_changes`: one entry per existing test you changed or deleted: `file` (its path), `test` (the test's name) and `reason` (one line: why the change needed it). Empty when you changed none.

## Task description

### {{title}}

{{body}}

### Comments from {{ownerName}}

{{comments}}

{{writeup}}The owner's comments may refer to this write-up, for example 'build steps 1–3'. Follow what the comments ask; the write-up alone is not a request.
