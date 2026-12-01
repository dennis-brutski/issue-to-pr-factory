# Flaky tests: end the reruns, then make the behaviour tests faster

## Why

CI fails without a code reason: of the last 97 CI runs, 9 failed and 7 needed a rerun (as of 2026-12-01). Each rerun costs the owner a look and about 4 minutes, and each red pull request made by the factory looks like the factory's fault. The owner wants both: **no more reruns**, and **a faster test run**.

## What CI shows

The 19 test failures in those runs, by cause:

| Cause | Failures | State |
|---|---|---|
| `usage-limit.test.mjs` counted the reset from the test start | 7 | fixed (#319) |
| Unit tests whose idle or total limit is 300 ms–3 s of real time, measured from the moment the child process starts (`test/exec.test.mjs:62,70`, `test/agent.test.mjs:419,429`) | 8 | open |
| Two fake `claude` processes rewrote the shared script file at once ("Unexpected end of JSON input") | 2 | fixed (#324, a lock) |
| `workflow.test.mjs:46`: the factory exited with "the clone's git config … was changed" before the run labelled the issue `agent:needs-human`; the test then waited 2 minutes for a label that could no longer come | 1 | open |
| `lifecycle.test.mjs:11`: after Ctrl-C twice and a restart, `gh api user` failed with an empty message | 1 | open |

What makes all of them worse is load. CI runs on a 4-core runner (`ubuntu-latest`, public repo), and `npm test` runs 16 test files at a time (`--test-concurrency=16` in `package.json`). Each behaviour test starts a whole factory with git, a fake `gh` and a fake `claude`: 92 tests take over 3 s each, about 800 s of work squeezed into 138 s. Starting a Node process alone can then take seconds, which is why a 3 s idle limit measured from the spawn fails.

The same picture as in the literature: large tests flake far more than small ones (Google: 14 % against 0.5 %); fixed waits and the real clock are the top causes; retries hide flakes instead of fixing them.

## Goals

- CI needs no reruns for test failures that have no code reason.
- `npm test` gets faster, on CI and locally.
- A failing test still names the one thing that broke.

## Non-goals

- Retrying failed tests, in CI or in the runner.
- Rewriting the factory's code to make it easier to test, beyond what a found race needs.
- Changing the unit tests other than the four named above.

## Anti-goals

Any of these makes the work a failure even when CI turns green:

- A test that checks less than before: a removed assertion, a looser expected value, a skipped case.
- Long merged tests where one failure hides every check after it.
- Waits made longer so the flakes stop: that makes the run slower, the opposite of the second goal.

## Approaches considered

- **A. Fix each cause, then share one factory per test file (picked).** Fixes the flakes where they come from, then removes most factory starts while keeping one `test()` per check.
- **B. Fix each cause, then fold tests into a few long scenario tests.** The most time saved, but one failure hides every later check and the message gets vague. Works against finding flakes fast.
- **C. Fix each cause and run fewer test files at once.** The least work, but the run gets slower (about 3–4 min instead of 2.3), so it misses the second goal.
- **A fake clock in the behaviour tests: rejected.** A fake clock only reaches the test's own process; the factory runs as its own process, and the behaviour tests wait on processes (git, `gh`, `claude`), not on timers. The unit tests already pass a `now` where time matters (`loop`, `stages`, `screen`, `live`).

## Design

Two steps, each a factory issue of its own. Step 1 alone should end the reruns; step 2 makes the run faster.

### Step 1: the causes, and less load

1. **Short limits in `exec` and `agent` tests.** The idle and total limits count from the spawn, so a slow Node start eats the margin. Make each of the four tests independent of start-up time, for example by having the child print a first line before the timed part starts and counting from there, or by limits wide enough for a loaded machine, as long as the test stays short. `lib/agent.mjs` is protected; the fix stays in the tests unless the issue lists it.
2. **A fatal stop parks running issues first (owner's decision).** When the poll finds planted git config (`factory.mjs:94`), the factory stops on purpose and today gives each run 15 s (`WRAP_UP_MS`, `factory.mjs:105-112`) to park through its own stage. Under load that took longer, so the issue stayed `agent:in-progress` with no comment. New order: the factory itself first labels each running issue `agent:needs-human` and posts the stop comment with the fatal error, then stops the sessions; the 15 s bound and `recover()` stay for what is left. A run stopped this way must not park a second time (no second comment). `workflow.test.mjs:46` stays as it is.
3. **`gh api user` failing after a restart in `lifecycle.test.mjs`.** Reproduced in an interactive session before the issue is filed (the test run many times with 16 at a time), so the issue names the cause. Likely places: the fake `gh`'s state lock left behind by a killed process, or a `gh` killed with the factory's process group. Fix where it is: the fake, or the factory if it kills too much.
4. **A wait stops when the factory has exited.** `world.until` waits at least 2 minutes (`UNTIL_FLOOR_MS`). When the factory process has already exited, nothing can change any more: `until` fails at once, with the exit code and the factory's output.
5. **As many test files at once as the machine has cores.** In `package.json`, drop `--test-concurrency=16` and let `node --test` use its default (the number of cores less one), or set it to the number of cores. `package.json` is protected: the issue lists it under "Protected files that change".

**Issues (planner's call):** one issue per item above, each small enough for one factory run; item 5 alone touches a protected file, so only its pull request is a draft. Items 2 and 4 need behaviour or unit tests of their own; item 3's issue is filed once its cause is found.

Done when 20 CI runs of `main` in a row need no rerun, and `npm test` locally is no slower than today. Step 2 does not wait for that count (planner's call): it starts once step 1 is merged, and the count goes on meanwhile; a new flake then points at the file just converted.

### Step 2: one factory per file

Today almost every behaviour test builds its own world and starts its own factory for one issue; 48 of the 96 scripts run the same gate → implement → clean flow, and a factory start alone takes about 5 s on CI.

- A test file builds **one** world and starts **one** factory in `before()`, and stops it in `after()`.
- Each `test()` makes its **own issue** in that world and checks only that issue: its labels, comments, pull request and its own lines of the factory's output (lines start with `#<n> │`).
- The tests of such a file run **at the same time** (`describe(…, { concurrency: true })`); otherwise node:test runs them one after the other and sharing saves little.
- Tests that need different settings (`world({ settings })`) share a factory only with tests that have the same settings.
- These stay alone, with their own world: tests that stop or restart the factory (`lifecycle`, `stop`, `usage-limit`), tests that count across the whole world (`stats`, "0 eligible", the live footer, `many-issues`), and `world.test.mjs`, which tests the world itself.
- Convert file by file, the largest first (`implement`, `rework`, `tests-that-change`, `test-concerns`, `pr-body`). One issue may cover several files.

Done when `npm test` on CI is clearly faster than today's 138 s, and no test lost an assertion.

## Left to the builder

- The exact fix for each open cause in step 1, once reproduced.
- Whether step 1's concurrency is Node's default or the core count.
- How many issues a shared factory may run at once (`maxParallel` in the shared world).
- Which tests share a factory, within the rules above.

## Sources

- Google Testing Blog, "Where do our flaky tests come from?" (2017): https://testing.googleblog.com/2017/04/where-do-our-flaky-tests-come-from.html
- Software Engineering at Google, ch. 14 "Larger Testing": https://abseil.io/resources/swe-book/html/ch14.html
- Wikipedia, "Flaky test": https://en.wikipedia.org/wiki/Flaky_test
