<!-- session: gate -->
# Can issue #{{number}} be built as written?

Read the issue and the code it concerns. Do not change any file.

The branch may already hold earlier work on this issue (`git log {{baseSha}}..HEAD`). The issue's claims are about the code before this issue's work: judge each one against the base commit `{{baseSha}}` (`git show {{baseSha}}:<path>`, `git grep <text> {{baseSha}}`), not against the worktree. Earlier work on the branch is not a reason to say the issue is done.

{{rules}}

## What to report

- `confidence`: 0–100. How clearly can this be built as written, without guessing what {{ownerName}} wants? 90+ means every behaviour is stated or obvious from the code. Below 70 means you would have to guess something that changes what gets built.
- `scores`: `{ clarity, size, checkable }`, each 1–3 (3 good, 2 partial, 1 bad). A score of 1 stops the run, whatever the confidence.
  - `clarity`: the outcome, the scope and what done means are decided.
  - `size`: one agent session can build it without someone steering.
  - `checkable`: a test or a check can show it works.
- `questions`: the specific questions whose answers would raise the score. Empty when confident. Each is `{ question, options, recommended }`. Ask only what changes what gets built; decide small things yourself.
  - `options`: 2–4 answers of a few words each. No "other" option.
  - `recommended`: the index of the option the code or the issue points to, listed first; `null` when none does.
- `contradictions`: statements in the issue that cannot all hold. One line each, naming both parts, for example "Item 2 says the list stays as it is; item 4 adds a field to it." Any contradiction stops the run, whatever the confidence. Empty when there are none.
- `missing`: files, functions or tests the issue names that do not exist in the repo and that the issue does not ask to create. One per entry. These do not stop the run on their own. Empty when there are none.
- `claims`: each statement the issue makes about how the code behaves today, for example "`look.mjs` drops lines without an icon" or "the failure is in `X` because `Y` is never set". Only claims about the current code, not about what to build. Treat the issue as the claim under test and the code as the source of truth: read the code each claim is about, as it is at the base commit, before you judge it. Each is `{ claim, verdict, evidence }`.
  - `claim`: one checkable statement, in a single line.
  - `verdict` is `holds`, `wrong` or `unclear`. `wrong` only when the code shows otherwise; `unclear` when the code alone cannot tell, for example it depends on runtime data.
  - `evidence`: the file and line that shows it, or why it can't be told.
  - Any `wrong` claim stops the run, whatever the confidence. `unclear` claims do not stop it on their own. Empty when the issue makes no such claims.
- `difficulty`: how hard the change is to build.
  - `simple`: one or two files, the behaviour is stated or obvious, and the test to write is clear.
  - `hard`: touches confinement, sandboxing, git internals, concurrency or several modules at once.
  - `normal`: everything else. When in doubt, pick the harder one.
- `files`: the paths the change will most likely add or modify. Your best guess.

## Task description

### {{title}}

{{body}}

### Comments from {{ownerName}}

{{comments}}

{{writeup}}The owner's comments may refer to this write-up, for example 'build steps 1–3'. Follow what the comments ask; the write-up alone is not a request.
