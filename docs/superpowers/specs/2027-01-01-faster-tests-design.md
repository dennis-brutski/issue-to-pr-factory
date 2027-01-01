# Faster tests: run the factory in a thread of the test

## Why

The tests run all the time: by hand, by every agent session, before every push and in CI. The owner wants them about 100 times faster, the behaviour tests above all.

## What was measured (2027-01-01)

| Where | `npm test` |
|---|---|
| CI, 4 cores, real `bwrap` | 212 s |
| A sandbox on the owner's machine, 24 cores, stand-in `bwrap` | 87 s (71 s without coverage) |
| The owner's machine outside a sandbox, real `bwrap` | not measured; `AGENTS.md` says about 30 s |

Inside an agent's sandbox `bwrap` cannot start, so the tests use the stand-in in `test/behavior/fakes/bwrap-bin/`, a Node script.

One typical behaviour test (a clear issue becomes a pull request) took 2.4 s in the sandbox. The factory started about 100 processes one after another: 34 git commands through the stand-in (28 ms each, git alone 1 ms), 41 other git commands, 15 fake `gh` and 4 fake `claude` (35 to 50 ms each, almost all of it Node starting).

Tests in one file run one after another, so the longest file (`web.test.mjs`, 59 s) sets the shortest possible run.

A throwaway copy ran the factory in a worker thread, with the fakes answering in the same thread and no `bwrap`:

| | Before | Throwaway copy |
|---|---|---|
| One clear issue | 2.4 s | 0.75 s |
| `implement.test.mjs`, 11 tests | 25.6 s | 3.8 s, tests at the same time |
| The 47 behaviour files without `web`, `world`, `fake-gh` and `fake-claude-session` | not measured alone | 15 s |

`factory.mjs` did not change for this, and coverage is counted in threads.

## Goal, and what is not promised

- First goal: all tests in about 10 s on 24 cores. That is an estimate from the numbers above.
- **100 times is not reached by this design.** What is left is about 1 to 2 s of CPU time per test, more than half of it in the system, not in our code. Loading the factory's code into a thread is about 0.1 s of it. The likely cause of the rest is starting git from one large process with many threads; that is a guess, not measured.
- After the issues below, measure again. Then the owner decides whether to go on, with git in memory as the next step.

## Non-goals

- Changing `factory.mjs` or `lib/` for the tests: no option or hook that only a test uses.
- A second test command. The few tests that need real processes stay in `npm test`.
- Running only the tests a change touches: nearly every behaviour test touches nearly every module.

## Anti-goals

- A test that checks less: a removed assertion, a looser value, a skipped case.
- Shorter waits that make a test fail on a busy machine.
- Losing the proof that confinement, kills and locks work with real processes.

## Approaches

- **A. Everything in memory, git too.** The fastest, but the code that talks to git, GitHub and Claude is no longer tested, and a git stand-in can differ from git.
- **B. Replace the processes, not the code (picked).** Every process but the setup proxy's bridge starts through `run` in `lib/exec.mjs`. In the test's thread, `spawn` is replaced: `gh` and `claude` are answered by today's fakes, `bwrap` is left out and its command runs directly, and git stays real.
- **C. Tune today's tests.** A quicker stand-in and tests at the same time. Its parts are in B as well.

The factory runs in a worker thread, not in the test's own thread. `factory.mjs` keeps its state at the top of the file, reads `process.env` and ends with `process.exit`. A thread has its own copy of all three, so several factories run side by side and the file stays as it is.

## What stays a real process

- Tests that set `home`: in a thread `os.homedir()` gives the real home folder, not the `HOME` of the thread's environment (checked).
- Tests that kill the factory or stop it twice: ending a thread does not end the processes it started, and the lock file holds the test's own process id, which is still alive.
- Tests of what the sandbox, the environment and git's data may do: `held-out-copy`, `secrets`, `workflow`, `setup-guard`, `replace`.
- All of `lifecycle.test.mjs`. It has full runs from issue to pull request, so the whole path is still tested with real processes and, where it works, real `bwrap`.
- `world.test.mjs`, which tests the test world itself.

## Danger

`killGroup` in `lib/exec.mjs` calls `process.kill(-child.pid)`. An answered fake has no process. If its `pid` were 0, that call would kill the test run's own process group. Its `pid` must be undefined, and a test must prove it.

## Issues, in order

1. The stand-in `bwrap` as a shell script. On its own.
2. The fake `gh` and `claude` can answer inside a process.
3. The factory in a thread, for `implement.test.mjs` only, with numbers. Needs 2. If one test does not run at least twice as fast, stop here.
4. All other behaviour tests in threads, but for the list above. Needs 3.
5. Tests of one file at the same time. Needs 4.
6. The long waits written into tests. Needs 5.
