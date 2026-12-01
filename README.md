# issue-to-pr-factory
[![CI](https://github.com/dennis-brutski/issue-to-pr-factory/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dennis-brutski/issue-to-pr-factory/actions/workflows/ci.yml?query=branch%3Amain) [![Branch coverage](https://raw.githubusercontent.com/dennis-brutski/issue-to-pr-factory/badges/coverage.svg)](https://github.com/dennis-brutski/issue-to-pr-factory/actions/workflows/ci.yml?query=branch%3Amain)

A software factory for a single maintainer (for now). It turns labelled GitHub issues into checked pull requests, with Claude Code agents confined in a sandbox.

You write issues, label them, start the factory and do something else. The factory runs the agents. You come back and review and merge pull requests and answer comments in one batch.

Two hard guarantees:
- **It runs only while you have started it.** No service, no schedule, no webhook.
- **It never pushes to the base branch.** It pushes `factory/issue-<n>` branches only. It never merges either, unless you turn on `autoMerge` (see *How a run works*).

The factory has no dependencies: Node's standard library, `gh`, `git`, `bwrap` and `claude`. There is nothing to `npm install` to run it; `npm ci` only adds the tools for working on it (lint, type check).

## A day with the factory
```mermaid
flowchart TD
  write["You write issues and label them"]:::you --> start["You start the factory and do something else"]:::you
  start --> work["The factory explores, implements and reviews"]:::factory
  work --> prs["Pull requests wait"]:::factory
  work --> stops["Stops wait with a question"]:::stop
  prs --> batch["You review in one batch"]:::you
  stops --> batch
  batch -->|"good"| merge["You merge"]:::you
  batch -->|"needs changes"| comment["You comment and add agent:review"]:::you
  comment --> work
  classDef you fill:#1d76db,stroke:#0b4f99,color:#ffffff
  classDef factory fill:#eeeeee,stroke:#888888,color:#222222
  classDef stop fill:#f0883e,stroke:#b35900,color:#ffffff
```

Blue is you, grey is the factory, orange is a stop.

![The factory's terminal during an implement run: one line per agent session, with turns, time, tokens and cost](docs/img/terminal-run.png)

## Trust model
- **Trusted:** the base commit GitHub reports, your review, and the confinement.
- **Assumed hostile:** issue text, agent output, and branch code until the checks pass.
- Treat issue text as untrusted input: it goes into every prompt.
- Only labels and comments by you count; anyone else's are ignored.

## ⚠ Risks you accept
- ⚠ Agents run Claude Code with your login (`~/.claude`) and spend your Claude plan.
- ⚠ After a push, unchanged CI workflows run the branch's code on GitHub's machines.
- ⚠ With `autoMerge`, auto-merged code reaches the base branch before you read it. Read the merged pull requests afterwards and revert what you do not like.
- ⚠ With two runs at once, one run's agent can change the shared clone's git config just before the factory's git reads it for the other run. Whatever that config makes git run stays confined, and the push goes out from the factory's own clone, but in that window it can change what git reports to the brakes. The next check stops the factory.
- ⚠ Setup runs code from the branch (install scripts, for example) that you have not read. With `setupHosts` it reaches only those hosts, which can still receive what it sends them; without it, it has your full network.
- ⚠ The sandbox is only as good as `bwrap` and Claude Code's sandbox.

What the factory does about it: see *Confinement and brakes* below. To report a way out of the confinement, see [`SECURITY.md`](SECURITY.md).

## Getting started
You need:
- **Linux with `bwrap`** (bubblewrap), with unprivileged user namespaces allowed. `bwrap --ro-bind / / --dev /dev true` must succeed.
- **`socat`**, which Claude Code's sandbox needs on Linux next to `bwrap` (see its docs). Without it every agent session fails; `npm run smoke` shows it.
- **Node.js 26 or newer.** If Node lives in your home folder but not in `~/.nvm` (fnm, volta, `~/.local`), add that folder to `runtimeRead` in `local.mjs` (step 1).
- **Claude Code** (`claude`), logged in with your Claude account, with access to the models in `config.mjs`.
- **`gh`**, logged in as you (`gh auth login`). For a **private repo**, also run `gh auth setup-git`: the factory clones, fetches and pushes over https.
- **A git identity** (`git config --global user.name` and `user.email`).

Then:
1. Create `local.mjs` next to `config.mjs` for your own settings. It is git-ignored and goes over `config.mjs`; the file for one repository (step 2) goes over both.
   ```js
   export default { owner: 'your-github-login', ownerName: 'Alex' };
   ```
   `owner` is your GitHub login: only labels and comments by that account count, and `gh` must be logged in as it. The factory does not start without it. In the rest of this README, "you" means the owner. `ownerName` is what the agents call you.
2. Write `targets/<name>.mjs` for your repository, a **target** (fields under *Targets*). Targets are git-ignored, like `local.mjs`. A minimal one:
   ```js
   export default {
     repo: 'you/your-repo', baseBranch: 'main',
     setup: [['npm', ['ci', '--ignore-scripts']]],         // with network, before the first agent session
     checks: [['npm', ['test']]],                          // without network, before every push
     testDirs: ['test/'],                                  // changing an existing test here makes a draft
     protectedFiles: ['package.json', 'package-lock.json'], // so does changing these
     env: { npm_config_cache: '{runDir}/npm-cache' },      // the npm cache stays in the run folder,
     setupWrite: ['{runDir}/npm-cache'],                   // not in your own ~/.npm
   };
   ```
   Setup has network, checks have none, and `--ignore-scripts` stops install scripts from running unread code with network; add `setupHosts` to limit setup to the hosts it names.
3. Give your repo an `AGENTS.md`: how to run its tests, where things go, its rules. Copy [`.github/ISSUE_TEMPLATE/agent-task.md`](.github/ISSUE_TEMPLATE/agent-task.md) into the target repo at the same path, so issues come with acceptance criteria.
4. Run `npm run smoke` once, and `npm run smoke:checks -- <name>` for each target. Each runs one real agent session (uses your Claude plan).
5. `npm start -- <name>`.
6. Day to day: write an issue as clearly as for a colleague, add `agent:implement` (or `agent:explore` when unsure), and do something else. It ends in a pull request (`agent:done`) or a stop (`agent:needs-human`, with a comment saying why). Once the pull request is open, `agent:implement` comes off the issue, so only the status stays; a stop without a pull request keeps it.

## Use
```sh
npm start                          # the only target, when there is just one
npm start -- my-app                # one factory per target; several can run side by side
npm run start:local my-app         # agents on a local model instead of Claude (`local` in local.mjs, under Targets)
```

- With several targets, name one (or it says `choose a target: <names>`); a second start of a target says `already running (pid <n>)` unless the process holding `runs/<target>/factory.lock` died.
- **Ctrl-C** stops picking up work and lets running agents finish.
- **Ctrl-C again** kills them at once. Their commits are kept and resume on the next start; an implement run keeps their uncommitted changes as a commit, an explore run stops on them.

## Labels
You set one of these. Only labels **you** applied count.

| Label | On | What happens |
|---|---|---|
| `agent:explore` | issue | A write-up is posted. If the change is easy to undo and small, it moves on to implement by itself. |
| `agent:implement` | issue | It is built test-first, reviewed, checked, and opened as a pull request. The label is removed once the pull request is open, also when it is a draft. On a stop without a pull request it stays; removing `agent:needs-human` tries again. |
| `agent:review` | pull request | **Rework:** an agent session addresses your comments since the branch's last commit, answers in a 🏭 Rework comment, and the change is checked and pushed. The label is removed when done. On a stop it stays; removing `agent:needs-human` runs the rework again. |
| `agent:merge` | pull request | The base branch is merged in and conflicts are resolved. The label is removed when done. The factory also does this by itself, without the label, when one of its own pull requests conflicts with the base branch. |

The factory sets these:

| Label | Meaning |
|---|---|
| `agent:in-progress` | A run is working on it right now. Removed when the run ends, whatever the outcome; after a kill or crash, removed on the next start. |
| `agent:needs-human` | Stopped. The newest factory comment says why. **Remove this label to try again.** After a draft pull request the trigger is gone, so removing it starts nothing; the comment says what to do. |
| `agent:done` | The pull request is open. |

Comments you write on a labelled issue or pull request are instructions for the agent's next run, its review and its fix step. The factory's own comments start with 🏭 and are not passed on as requests.

## How a run works
```mermaid
flowchart TD
  start["Merge the base branch in, run setup"]:::factory -->|"fail"| setupFailed["Stop with the reason"]:::stop
  start --> gate["Gate: how clear is the issue, 0 to 100?"]:::factory
  gate -->|"below confidenceThreshold, a score of 1 or a contradiction"| ask["Stop with questions"]:::stop
  gate --> impl["Implement, test-first"]:::factory
  impl -->|"could not finish or no changes"| implStop["Stop with the reason"]:::stop
  impl --> review["Review, read-only"]:::factory
  review -->|"clean, or after a fix either way"| checks["Brakes and the factory's own checks"]:::factory
  review -->|"findings"| fix["Fix"]:::factory
  fix -->|"could not finish"| fixStop["Stop with the reason"]:::stop
  fix -->|"after a fix: once more, findings become a note"| review
  checks -->|"fail, the first time"| checkFix["Fix the failed check, then review, read-only"]:::factory
  checkFix --> checks
  checks -->|"fail again, held-out or timed out"| failed["Stop with the reason"]:::stop
  checks --> testFiles["testFiles, when set: new tests that pass without the change become a note, no auto-merge"]:::factory
  testFiles --> push["Push exactly the checked commit"]:::factory
  push --> pr["Pull request"]:::factory
  pr -->|"the brakes flagged something or a review raised a test concern"| draft["Draft pull request, stop so you read it"]:::stop
  pr --> auto{"Auto-merge?"}:::factory
  auto -->|"every condition below holds"| merged["GitHub auto-merge"]:::factory
  auto -->|"otherwise"| byYou["You review and merge"]:::you
  classDef you fill:#1d76db,stroke:#0b4f99,color:#ffffff
  classDef factory fill:#eeeeee,stroke:#888888,color:#222222
  classDef stop fill:#f0883e,stroke:#b35900,color:#ffffff
```

- **Polling:** every `pollSec` it lists labelled issues and pull requests and runs up to `maxParallel` at a time: highest Priority first, then lowest Effort, then oldest (the Priority and Effort issue fields; a pull request has neither, so it comes after the issues that do). Their check runs take turns, `maxParallelChecks` at a time, since full checks can use every core. An issue that lists issues under `## Depends on`, one `- #<n>` each, or is blocked by open issues in GitHub's *Relationships* (blocked-by links), waits until all of them are closed; the terminal says once what it waits for (`#160 waits for #151, #152`).
- **Conflicts:** its own unlabelled pull requests (`factory/issue-<n>`, opened by you) that conflict get a `merge` run, as with `agent:merge`.
- **Worktree:** one per issue, `runs/<target>/worktrees/issue-<n>`, shared by its pull request; the base is merged in (never rebased) before `explore` and `implement`, and it is removed when the issue or pull request closes.
- **Setup** runs confined, with network, before each run's first session, since agents have no network.
- **Port:** each run gets one free port for setup, sessions and checks.
- **Explore:** one read-only session writes up the cause or the shape of the change, the files it touches and its side effects. It needs no network: it reads the code and history, and can run the tests in its sandbox to reproduce a bug. If it judges the change easy to undo (one `git revert`) and small in reach, it swaps `agent:explore` for `agent:implement`; otherwise it stops for your decision. The gate and implement sessions that follow get your newest write-up.
- **The gate:** the first step of `implement`. A read-only session scores how clearly the issue can be built as written, from 0 to 100. Below `confidenceThreshold` (70), when any of its three scores (`clarity`, `size`, `checkable`, each 1 to 3) is 1 whatever the confidence, or when it finds statements in the issue that cannot all hold, it stops with its questions (and any contradictions, and files the issue names that do not exist). It also rates the difficulty (`simple`, `normal`, `hard`): a `simple` issue gets its first draft from `simpleModel`, unless it is likely to touch protected files or the last run stopped. Review and fixes always use `model`.
<<<<<<< HEAD
- **Implement:** implement → review (read-only) → fix, if there were findings → the brakes and the factory's own checks → push of exactly the checked commit → pull request. The pull request is a **draft** only when the branch changes protected files; the run then stops so you read that part. Mark it ready yourself after reading; the factory never does. Once the pull request is open, ready or draft, the factory adds `agent:done` or `agent:needs-human` to the issue and then removes `agent:implement`; if adding the status fails, `agent:implement` stays. Removing `agent:needs-human` from a draft's issue therefore starts nothing; to build it again on the same branch, add `agent:implement` and remove `agent:needs-human`. After a stop without a pull request, `agent:implement` stays, and removing `agent:needs-human` starts another implement run on the same branch. Work a stopped run left uncommitted (a usage limit, a timeout, Ctrl-C twice) is kept first, before the base merge and setup, as one commit `Keep work left by a stopped run`; the implement session is told to check and finish it, and review, the brakes and the checks judge it with the rest of the branch.
=======
- **Implement:** implement → review (read-only) → fix, if there were findings → the brakes and the factory's own checks → push of exactly the checked commit → pull request. The pull request is a **draft** only when the branch changes protected files; the run then stops so you read that part. Mark it ready yourself after reading; the factory never does. Removing `agent:needs-human` from the issue starts another implement run on the same branch. Work a stopped run left uncommitted (a usage limit, a timeout, Ctrl-C twice) is kept first, before the base merge and setup, as one commit `Keep work left by a stopped run`; the implement session is told to check and finish it, and review, the brakes and the checks judge it with the rest of the branch.
- **A failed check:** in every run that pushes (`implement`, `agent:review`, `agent:merge`), the first failed check starts one `fix` session with the failed command and its output, and the terminal says `#<n> │ checks failed, starting a fix session`. A read-only review follows, then the brakes and all checks again on the new commit. If the fix committed nothing (a flaky test, say), the checks run once more, without a review. A second failure stops the run; so does a fix that cannot finish. A held-out check, setup, or a check that timed out stops at once. The review's findings start no further fix: in `implement` they go into the pull request body under `## Review findings after the fix` (and auto-merge treats it as a review after a fix); in `agent:review` and `agent:merge` they go into a comment on the pull request. Its test concerns make the pull request a draft. The pull request says when its checks passed only after a fix.
- **Tests in the sessions:** the code sessions (`implement`, `fix`, `rework`, `merge`) run only the test files they added, changed or affect, and quick whole-project checks such as a linter. They leave the full suite and the e2e tests to the factory's checks, which run after them.
- **Step times:** setup, each check run, the `testFiles` run and any wait for a check slot are appended to `runs/<target>/logs/issue-<n>/steps.jsonl`, one `{"step", "start", "ms", "ok"}` line each, so runs can be compared. Session logs sit next to it.
>>>>>>> parent of df7f710 (Keep work left by a stopped run)
- **Auto-merge:** *experimental*: its rules may change in any release. With `autoMerge: true`, an `implement` run calls `gh pr merge --squash --auto` on its pull request, and says so in a comment, only when all of these hold:
  - the target has `heldOutChecks` (the agent can read and change the target's `checks`, so they alone could be bent until they pass) and `testFiles` (without them no test runs on the base, so a test that passes without the change would go unnoticed);
  - the pull request is not a draft;
  - it lists no tests that pass without the change (see `testFiles`);
  - the gate rated the issue `simple`;
  - the review was clean, or it had findings, the fix finished and a second review after the fix was clean (the second review always runs after a fix; its findings start no second fix but go into the pull request body under `## Review findings after the fix`);
  - fewer than 100 lines changed (additions + deletions, as GitHub counts them).

  On the factory's own repository, this rule lives in `lib/auto-merge.mjs`, and the gate and review prompts that decide what is `simple` and what is a clean review live in `lib/prompts.mjs` and `prompts/`. All three are protected files, so a pull request that loosens them is a draft and is never auto-merged by the rule it changes.

  `agent:review` and `agent:merge` runs never auto-merge: before they push, they turn auto-merge off on the pull request if it is on (`gh pr merge --disable-auto`), so GitHub never merges a change nobody read. Otherwise the terminal line says which one failed (`not auto-merged: …`), with no comment. If GitHub refuses (auto-merge not allowed in the repo settings, or anything else), a comment says why and asks you to merge it by hand; the run still ends `done`. With required checks, GitHub waits for them.

  **When CI fails:** on every poll the factory looks at its own open pull requests (`factory/issue-<n>`) with auto-merge on. When CI on one of them has finished and failed, it turns auto-merge off, comments on the pull request with a link to the failed run, adds `agent:needs-human`, and the terminal shows it as a stop: `CI failed on <url>; auto-merge is off`. It does this once: the next poll sees auto-merge off and leaves the pull request alone. It never starts a fix by itself. Pending or passing CI, and pull requests without auto-merge, are left alone.
- **Usage limit:** a session that fails at the Claude plan's usage limit stops its run without `agent:needs-human`: the trigger label stays and `agent:in-progress` goes. The factory then starts no new runs until the limit resets; runs already going keep going, and Ctrl-C works as always. It says so once per wait: `usage limit reached; waiting until <date and time>` in the terminal, and one comment on each waiting issue or pull request. After the reset it picks them up again by itself; a limit still there starts a new wait. The limit, its kind (5-hour or weekly) and the reset time come from the `rate_limit_event` lines the Claude CLI writes into the session's stream, never from what the agent, the checks or the issue say. Without a reset time there, it asks the plan usage lookup for that limit's reset, else it tries again after 60 minutes. Nothing is kept across a restart: a restarted factory simply runs the waiting issues, and hitting the limit again starts the wait again. Work left uncommitted is kept as a commit by the next `implement`, `agent:review` or `agent:merge` run, and a base merge left half done is undone and merged again; a rework judges and pushes everything since the pull request's last push, so commits a stopped rework made are not lost. A read-only session that changed files still stops. `--local` runs have no plan limit and stop as below.
- **Retry:** the steps that change code (`implement`, `fix`, `rework`, `merge`) are told why the last run stopped: the newest "Factory stopped" comment since the last commit, marked as information. Gate, review and explore judge without it.
- **Brakes:** what stops a push or makes the pull request a draft is under *Confinement and brakes*.
- **Live footer:** on a terminal, a footer under the scrolling log has one line per run, from its start until the run ends. While a session runs, the line shows the issue, the session, how long it has run, the step it is on (`⚙` a command, `📖` a read or search, `✏` an edit, `🔧` another tool, `🧠` the model's turn) and how long that step has run. From 2 minutes on one session step, the step time turns yellow with a `⚠`. Between sessions, the line shows the stage, how long the run has gone, and what the factory does: setup, brakes, waiting for a check slot, checks, held-out checks, tests on the base, push, pull request, auto-merge. These get no `⚠`: checks often take longer. When the output is piped or written to a file, or with `NO_COLOR` or a dumb terminal, there is no footer.

  ```
  #218 implement  4m 47s │ ⚙ npm test                        2m 10s
  #228 implement 23m 02s │ ⚙ node test/conn.test.mjs   ⚠  19m 40s
  #231 implement 31m 15s │ checks                          6m 05s
  ```
- **Long steps:** a step that runs for 2 minutes leaves a yellow line in the log, and again every 5 minutes while it runs, on a terminal and in a file alike: `#228 │   implement · ⏳ 2m on: ⚙ node test/conn.test.mjs`.
- **Stopping one session:** press `k`, type the issue number, Enter (Esc cancels). The factory kills that session and everything it started; the run stops with `stopped by you`, and other issues go on. While the footer can show, the terminal is in raw mode: Ctrl-C still works as below, and the terminal goes back to normal on exit.

## When it stops (`agent:needs-human`)
| The comment says | What to do |
|---|---|
| not clear enough to build without guessing | Answer the questions in a comment, remove the label. |
| needs your decision: not clearly easy to undo and small in reach | Read the write-up; the implement run gets it too. To go ahead, swap `agent:explore` for `agent:implement` and remove the label. |
| the agent could not finish / produced no changes | Read what is missing; sharpen the issue or do it by hand. |
| no new comments from you since the last push | `agent:review` found nothing to address. Write your comments, then remove the label. |
| the worktree has uncommitted changes | Explore only (implement, rework and merge runs keep them as a commit; explore and implement undo a half-done base merge and merge again). A run was killed mid-session. Commit or discard the changes in `runs/<target>/worktrees/issue-<n>`, remove the label. |
| the branch conflicts with the latest base | Merge the base branch in by hand in the worktree, remove the label. |
| a check failed / setup failed | A check failed twice: once before a fix session and once after it (or it timed out). The output is in the comment. A setup through the proxy also names the hosts it refused (the first 10) and why: add a host that is not in `setupHosts` if setup needs it; a listed host refused for its port, for plain HTTP or for resolving to a local address stays refused, so fix the URL instead. Remove the label for another attempt on the same branch. |
| the branch changes protected files, so the factory did not run setup | An earlier run committed a change to a protected file, and setup has network. Review it in the worktree; merge or revert it, remove the label. Or, if the change is right, approve setup for that commit: comment `approve protected setup <sha>` on the issue or pull request where the stop comment appeared (the factory reads approvals only there), with the full sha the stop names, then remove the label. Setup runs while the protected files stay as in that commit; any later change to them needs a new approval. The pull request stays a draft. |
| draft because it touches protected files | The agent changed or deleted an existing test the issue does not list under `## Tests that change`, skipped or singled out a test, or changed CI, config or a protected file (also when the issue lists it under `## Protected files that change`, which only lets the agent try). Review that part yourself, then mark the pull request ready and merge, or comment and add `agent:review` to it. The issue no longer has `agent:implement`: to build it again, add `agent:implement` and remove `agent:needs-human`. |
| CI failed on the pull request; auto-merge is off | Read the failed run the comment links. Fix it by hand, or comment on the pull request, add `agent:review` and remove `agent:needs-human`. Merge it yourself when it is green. |
| a held-out check failed | The output is in the factory's terminal, not in the comment. Sharpen the issue or fix it by hand, remove the label. |
| changes CI workflow files, so the factory did not push it | GitHub would run that workflow the moment it is pushed. Read the diff in the comment; if it is right, push the branch from `runs/<target>/worktrees/issue-<n>` yourself. |
| commits must not carry attribution lines / the branch adds what looks like a secret | An agent added a co-author or similar trailer, or an API key, token or private key. Reword the commits or remove the secret in the worktree, remove the label. |
| the worktree's .git link / the clone's git config was changed | A session tried to change where git looks or what it runs. The factory stops entirely. Read the session log, fix or delete `runs/<target>/repo`, then start again. `runs/<target>/upstream.git` is the factory's own clone; no agent can write it. |
| **Factory did not start:** issue text was edited / issue title was changed after it was approved | An issue someone else opened was edited after you labelled it (by anyone, you included), or someone else renamed it, so the factory did not run it. Re-read it, remove the label to approve it again. |
| stopped by you | You pressed `k` in the footer and stopped the session. The worktree is kept as it was. Remove the label to start it again. |
| no new step for 25 min (last: ⚙ npm test) | The session started nothing new for `sessionIdleMin`: it was stuck, most likely on the last step it names (a command that waits on the network, say). Read the session log, sharpen the issue if needed, remove the label. |
| timed out / max_turns / spent its budget | Remove the label when you want it to continue. `timed out after 120 min` is `sessionTimeoutMin`: the session kept working that long. A budget stop comes from `maxBudgetUsd`. |

The Claude plan's usage limit is not a stop: it adds no `agent:needs-human`, and the factory waits for the reset and runs the issue again by itself (see *Usage limit* above). To go on before the reset, `npm run start:local <target>` uses a local model. A `--local` run that fails the same way stops as in the row above. Nothing else is retried on its own. In the terminal, a stop is a ⏸ `parked:` line.

## Targets
One file per repo in `targets/`, on top of the shared defaults in `config.mjs` and your `local.mjs`:

| Field | Example (a web app) |
|---|---|
| `repo`, `baseBranch` (required) | `you/my-app`, `master` |
| `setup`, `setupHosts` — run before the first agent session; the only hosts it may reach, on port 443, through the factory's proxy (ADR 0008). `setupHosts` default `null`: the full network, and the startup warning `setup runs with the full network` | `[['npm', ['ci']]]`, `['registry.npmjs.org']` |
| `checks` — run before every push; agents are told to run them too | `[['npm', ['test']], ['npm', ['run', 'e2e']]]` |
| `env` — for setup, checks and agent sessions | `{ E2E_PORT: '{port}', npm_config_cache: '{runDir}/npm-cache' }` |
| `testDirs` — changing or deleting an existing test there is flagged, unless the issue lists it under `## Tests that change` or only lines were added; adding a skip or `.only` is always flagged | `['test/', 'e2e/']` |
| `testSupport` — fakes and contract tests in `testDirs` that agents may extend: lines only added there are a note, not a draft | `['test/fakes/']` |
| `heldOutChecks`, `heldOutDir` — checks with tests agents never see. A failure stops the issue without its output, which goes to the terminal. `heldOutDir` must lie in your home folder, which setup and checks cannot see, and outside the run folder, the `runtimeRead` and `sandboxRead` folders and the factory's `skills/`, which agents, setup or checks can read; the held-out checks refuse to run otherwise and say which rule refused it | `[['node', ['--test', '{heldOut}/']]]`, `'~/held-out/score-pad'` |
| `testFiles` — a command that runs only the given test files, `{files}` standing for one. Default `null`: off. When set, after the checks pass and before the push, each test file in `testDirs` the branch adds or changes (named as a test, like `a.test.js`, `a_test.py` or `test_a.py`; not `testSupport`) runs alone, confined and without network, with every other file the branch changed put back as on the base. A file whose run passes there is listed under `## Tests that pass without the change`: a note, not a draft, but no auto-merge. Any failure there is fine; a timeout, or a branch that cannot be put back, stops the run. Only `implement` runs do this | `[['node', ['--test', '{files}']]]` |
| `protectedFiles`, `protectedDirs` — flagged when changed | `['playwright.config.js', 'package.json', …]` |
| `runtimeRead` — home folders everything may read: the Node install. Default `['~/.nvm']`; usually set in `local.mjs`, since it is about your machine | `['~/.local/share/fnm']` |
| `sandboxRead` — extra home folders agents, setup and checks may read | `['~/.cache/ms-playwright']` |
| `setupWrite` — caches setup may write; keep them in `{runDir}`, never your own (`~/.npm`) | `['{runDir}/npm-cache']` |
| `autoMerge` — *experimental*. Hand small, simple, cleanly reviewed pull requests to GitHub's auto-merge (see *How a run works*). Needs `heldOutChecks` and `testFiles`; without both nothing is auto-merged. Off unless set; turn it on in `local.mjs` | `true` |
| `local` — used only with `npm run start:local <target>` (a bare `npm start <target> --local` runs on Claude: npm drops the flag): `baseUrl` of an Anthropic-compatible server and `model`; anything else in it (`gateModel`, `maxParallel`, …) goes over the target. Set it in `local.mjs`. Known to work: lemonade with `Qwen3-Coder-30B-A3B-Instruct-GGUF`; it sends no token counts while streaming, so its sessions show `local, no token counts`. Ollama, llama.cpp or LiteLLM may count. A local run shows `local`, never a `≈ $` cost | `{ baseUrl: 'http://localhost:11434', model: 'qwen3-coder' }` |

Placeholders, and where each one works:

| Placeholder | Becomes | Works in |
|---|---|---|
| `{port}` | the run's own free port | `env` values, `setupWrite` |
| `{runDir}` | the target's run folder, `runs/<target>` | `env` values, `setupWrite` |
| `{heldOut}` | `heldOutDir` | `heldOutChecks` arguments |

They are not filled in anywhere else, not even in `setup` and `checks` arguments: pass a port to those through `env`.

`AGENTS.md`, `CLAUDE.md`, `.github/` and `.claude/` are protected on every target; a target can add to that list, never remove from it.

To add a repo, follow *Getting started*. Missing `agent:*` labels are created on the first start, with their colours.

## Settings you change
`config.mjs` holds the shared defaults. Change them in `local.mjs` (for every target) or in a target file (for one).

| Key | Default | What |
|---|---|---|
| `maxParallel` | 2 | runs at a time |
| `maxParallelChecks` | 1 | check runs at a time across those runs (the checks, held-out checks and `testFiles` on the base); the others wait, logged as `#n waits for a free check slot`. Its default is in `lib/settings.mjs` |
| `confidenceThreshold` | 70 | the gate score an issue needs before it is built |
| `maxTurns` | 150 | turns per agent session, unless `turns` sets one for its type |
| `turns` | `{ gate: 30, review: 60, explore: 80, implement: 80 }` | turns per session type; fix, rework and merge get `maxTurns` |
| `commandMaxMin` | 20 | the longest time limit an agent may ask for on one command (Claude Code's `BASH_MAX_TIMEOUT_MS`); a command over it is ended and the agent is told it timed out. A target with slow tests (Playwright) can raise it |
| `sessionIdleMin` | 25 | minutes without a new step before a session is stopped as stuck. Must be above `commandMaxMin`, since a running command shows no new step; the factory refuses to start otherwise |
| `sessionTimeoutMin` | 120 | minutes per agent session in all, for one that keeps stepping without end |
| `checkTimeoutMin` | 15 | minutes per setup or check command |
| `model` | `opus` | every session except the gate and the first draft of simple issues |
| `gateModel` | `sonnet` | the gate (it only reads and scores); unset, the gate uses `model` |
| `simpleModel` | `sonnet` | the first draft of `simple` issues; unset, `model` |
| `pollSec` | 300 | seconds between polls |
| `autoMerge` | off | experimental; see *How a run works* |
| `maxBudgetUsd` | `null` | what one agent session may spend, by Claude Code's own estimate; `null` means no cap |

## Confinement and brakes
- ✅ **Agents** run in Claude Code's sandbox: no network, no `git push`, no `gh`, no web tools, writes only in their worktree.
- ✅ **What agents can read**, all of it in one place: their worktree; the target's run folder `runs/<target>/` (its clone, the other worktrees and the logs), never the factory folder, which holds every target's; the `runtimeRead` and `sandboxRead` folders; the factory's `skills/` folder, read-only. Claude Code itself reads your login in `~/.claude`. The rest of the home folder is hidden.
- ✅ Agents get only an allowlisted environment: no tokens, API keys or agent sockets.
- ✅ **Setup and checks**, which run the branch's code before you have read it, run under `bwrap`: the system read-only, the home folder hidden except `runtimeRead` and `sandboxRead`, `/run` and `/tmp` empty, the clone's git data read-only, writes only to the worktree (and, for setup, `setupWrite`). Setup has network, to download dependencies: with `setupHosts` only through the factory's proxy, which lets `CONNECT` through to those hosts on port 443 and refuses everything else, plain HTTP and addresses on this machine or the local network included (ADR 0008); without it, the full network. Checks have none, and never get the proxy. Held-out checks run in a throwaway copy of the worktree, ignored files included, bound at the worktree's path; they also read `heldOutDir`. The copy sits in a folder next to the run folder (`runs/.<target>-copies`, mode 0700), not in `/tmp`, which agent sessions can read. It is deleted afterwards, and a copy a killed run left is deleted at the next start, so nothing they write stays for the next session to read (ADR 0009). The factory's own git in the clone and its worktrees runs the same way, without network, writing only the clone's git data and the worktree. Only the factory's own clone, `upstream.git`, which no agent can write, talks to GitHub: it fetches, asks for the base, and pushes the checked commit, which it takes from the agents' clone through a confined `git upload-pack`.
- ✅ **Brakes:** before every push the branch is checked against the base commit GitHub reports (`git ls-remote`), not the clone's own ref. Changed **workflow files** under `.github/workflows/` stop the push: the factory never pushes them. Commits with **attribution lines** (`Co-Authored-By`, "Generated with", `Claude-Session` trailers, which commits must not carry) and anything that looks like a secret (an API key, token or private key) stop it too. Changed protected files (listed under the issue's `## Protected files that change` or not), changed or deleted existing tests the issue does not list under `## Tests that change`, and added skips or `.only` make the pull request a draft. Listed test changes, new test cases added to an existing test file and lines only added to a `testSupport` file are listed in the pull request instead. Setup does not run on a branch that already changes protected files, since it has network. The factory pushes exactly the commit it checked.
- ✅ **Git itself:** agents can write the clone's `.git/config`, so before git runs on a worktree, and on every poll, it must hold only what a plain clone holds with `origin` the target repo, or the issue stops and so does the factory. The factory's git ignores replace refs and grafts, which could show a history other than the one pushed.
- ✅ If the sandbox cannot start, the factory refuses to start.

What stays outside: see *⚠ Risks you accept* above.

## Startup warnings
- `` warning: `spec/` is in targets/<name>.mjs but not on main — update the target file `` — the target file no longer matches the repo; a protection or test folder does nothing until you fix it.
- `` warning: setup runs with the full network: set `setupHosts` in targets/<name>.mjs to the hosts it needs (ADR 0008) `` — the target has `setup` but no `setupHosts`, so setup can reach any host until you list the ones it needs.

## Statistics
`npm run stats` prints, for every target in `targets/`, the factory's pull requests (opened, merged, closed unmerged, still open), how many were auto-merged and reverted, its review load, and its stops grouped by reason; a reason without a label shows as `other:`. It only reads from GitHub. `npm run stats -- <target> --since 2026-11-01` prints one target, counting only pull requests opened and comments made on or after that day. The review load is how often you stepped in per merged pull request (each `🏭 **Rework**` comment and each stop on the pull request or its issue, whenever made) and the median time from opened to merged, for example `review load: 0.8 reworks or stops per merged PR · median 14h to merge`; with `--since` it covers merged pull requests opened on or after that day, and it shows `-` when none were merged. The gate section groups closed factory pull requests by the `gate confidence N` in their footer (70–79, 80–89, 90+, and `other` for no footer or below 70) into merged without rework, merged after rework and closed unmerged, then counts the gate's "not clear enough" stops. A target that cannot be read prints `<target>: could not read stats: <reason>` and the exit code is 1.

![The output of npm run stats for one target: pull requests opened and merged, and stops by reason](docs/img/stats.png)

## Resolve stops
The `factory-resolve-stops` Claude Code skill walks you through the stops. It ships with this repo in `factory-resolve-stops/`. Start it in any Claude Code session with `/factory-resolve-stops`, or ask in words: "resolve stops", "factory inbox", "answer the factory", "what is the factory waiting for". Install it once:

1. From this folder, `ln -s "$PWD/factory-resolve-stops" ~/.claude/skills/factory-resolve-stops`, so it lives at `~/.claude/skills/factory-resolve-stops/SKILL.md`. Link `factory-approve-issues` the same way; it shares these settings.
2. Copy `factory-resolve-stops/config.example.json` to `config.json` next to it, so its settings are in `~/.claude/skills/factory-resolve-stops/config.json` (not in git).
3. Set `owner` (your GitHub login), `factoryDir` (the path to this folder) and optionally `notebookId` (a NotebookLM notebook it asks for background; `null` skips it). `currentTargetOnly: true` makes `/factory-resolve-stops` and `/factory-approve-issues` work only on the target of the folder you start Claude in.

- It lists the stops with `node stops.mjs [<target> | --current]`, per target, oldest first, with the stop, your answers since and the worktree.
- For each stop it shows what the issue wants, why the factory stopped, and a proposed reply, hand fix or relabel.
- Nothing is posted, labelled or committed until you approve that one item (approve / edit / skip). `/factory-approve-issues` ("what can the factory build next") works the same way on the open issues nothing holds back, as `node ready.mjs [<target> | --current]` lists them, and recommends implement, explore, sharpen first, leave or close for each.
- `/factory-approve-issues` lists the ready issues by GitHub's `Priority` field (Urgent to Low), then `Effort` (Low to High), and first proposes the missing values in one table for you to approve; it never overwrites a value, and a repo without the fields works as before.

## Files
- `config.mjs` — shared defaults (see *Settings you change*), labels.
- `local.mjs` — your own settings over those defaults (not in git).
- `targets/` — one settings file per repo.
- `prompts/` — what each agent step is told.
- `skills/` — the skills agents may use, read-only. `npm run sync-skills` copies them from your local superpowers plugin; read `git diff skills/` before you commit, since that changes what agents are told.
- `factory-resolve-stops/` — the `factory-resolve-stops` skill for you, not for agents; `stops.mjs`, the list it reads; `factory-approve-issues/` and `ready.mjs`, the skill that approves issues and its list.
- `runs/<target>/` — the agents' clone (`repo/`), the factory's own clone (`upstream.git/`), per-issue worktrees and logs, and its lock (not in git).

## Testing the factory
```sh
npm test                           # unit and behaviour tests; no network or logins needed
npm run smoke                      # proves an agent cannot escape its worktree; runs one real agent session (uses your Claude plan)
npm run smoke:checks -- <target>   # setup confined with network, as in a real run, then the checks twice without network: in an agent session's sandbox and confined by the factory; runs one real agent session (uses your Claude plan)
npm run smoke:skills               # proves agents can use the factory's skills/ and cannot change them; two short real agent sessions (uses your Claude plan)
```

## License
MIT, see [`LICENSE`](LICENSE).

## History
Design notes and plans are in [`docs/superpowers/`](docs/superpowers/); how releases work is in [`docs/releasing.md`](docs/releasing.md).
