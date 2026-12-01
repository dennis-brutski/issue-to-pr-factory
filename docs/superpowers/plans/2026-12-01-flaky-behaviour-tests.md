# Flaky tests: end the reruns, then faster behaviour tests — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CI needs no reruns for flakes, and `npm test` gets faster, without any test checking less.

**Architecture:** Step 1 fixes each flake where it comes from (short limits, the fatal-stop order, a fake `gh` failure, waits that outlive the factory) and runs fewer test files at once. Step 2 lets a behaviour test file share one world and one factory, each `test()` with its own issue.

**Tech Stack:** Node 26 standard library, `node:test`, the fake `gh` / `claude` in `test/behavior/fakes/`.

**Spec:** `docs/superpowers/specs/2026-12-01-flaky-behaviour-tests-design.md`

## Global Constraints

- No dependencies, no new dev dependencies (AGENTS.md rule 2).
- Never weaken a test: no removed assertions, looser expected values, `try`/`catch` around a failure or early `return` (rule 4). Name every changed test and why.
- Protected files change only when the task's issue lists them under `## Protected files that change`: here only `package.json` (Task 5).
- No retries of failed tests, in CI or in the runner.
- No wait made longer to hide a flake, except where a task pins a value below.
- `npm test`, `npm run lint`, `npm run typecheck` pass after every task.
- Each task becomes one factory issue (plain wording, `## Tests that change` listing every existing test file it edits), except Task 3, which is reproduced here first.

## Review Focus

1. A fatal stop while a run is **between sessions** (setup, checks, push): it has no stopper, and must still be parked by the factory. Pinned in Task 2, Step 1 (second test).
2. A run the factory parked must not post a **second** stop comment when its own catch runs later. Pinned in Task 2, Step 1.
3. `until` in a test that **restarts** the factory (`lifecycle`): between the first exit and the second start, no `until` may fail fast wrongly. Pinned in Task 4, Step 1 (third test).
4. A shared factory: one issue's output lines or pull request read by **another** issue's test. Pinned in Task 6, Step 1.
5. A shared factory with `maxParallelChecks: 1` serialises every check: the shared file gets slower, not faster. Pinned in Task 6, Step 3 (settings) and the timing check in Task 7.

---

## Step 1: end the reruns

### Task 1: Short-limit unit tests independent of Node start-up

**Files:**
- Modify: `test/exec.test.mjs:62-75`, `test/agent.test.mjs:419-433`

Cause: the idle and total limits count from the spawn; under load Node's start alone passed them. No product code changes.

- [ ] **Step 1: Widen the idle limit where it must not fire first.** Exact values:
  - `exec.test.mjs:62` ("each stdout line starts the idle time again…"): `idleMs: 3000` → `idleMs: 10_000`. Assertions unchanged; the child still prints 8 lines 500 ms apart, so the test takes as long as before.
  - `exec.test.mjs:70` ("the total timeout still ends a program that keeps printing"): `idleMs: 3000` → `idleMs: 10_000`, `timeoutMs: 4000` stays. The total limit then always fires first.
  - `agent.test.mjs:429` ("sessionTimeoutMin still stops…"): `sessionIdleMin: 0.005` → `0.05` (3 s), `sessionTimeoutMin: 0.01` stays. The total limit always fires first.
  - `agent.test.mjs:419` ("a session with no new step for sessionIdleMin is stopped…"): `sessionIdleMin: 0.005` → `0.05`, and the expected reason → `'no new step for 0.05 min (last: ⚙ npm test)'`. This one test gets ~3 s slower; it is the only way to let the first step arrive before the idle limit without touching `lib/agent.mjs` (protected).
- [ ] **Step 2: Check under load.** Run: `for i in 1 2 3 4 5; do node --test --test-concurrency=32 test/*.test.mjs test/behavior/*.test.mjs 2>&1 | grep -E "^ℹ fail"; done` — expected `ℹ fail 0` five times.
- [ ] **Step 3: Full checks, then commit** `"Keep the short-limit tests clear of a slow Node start"`.

### Task 2: A fatal stop parks running issues first

**Files:**
- Modify: `lib/stages.mjs` (runItem: register the run; the catch skips a park already made), `factory.mjs:105-112` (the fatal path)
- Test: `test/stages.test.mjs`, `test/behavior/workflow.test.mjs` (unchanged; must pass under load)

**Interfaces:**
- Produces: `deps.runs: Map<number, { target: number, stage: string, parked: boolean }>`, set by `runItem` at its start under `issueNumber`, deleted in its `finally`.
- Produces: `export async function parkRunning(deps: Deps, message: string): Promise<void>` in `lib/stages.mjs`. For each entry in `deps.runs` with `parked === false`: `gh.addLabel(cfg, target, cfg.states.needsHuman)`, then `gh.comment(cfg, target, say.stopped(stage, say.reasons.factoryError(message), cfg.states.needsHuman, null, cfg.triggers.review, cfg.triggers.implement))`, then `parked = true`. A failed call is logged (`#<n> could not record the park on GitHub: …`) and the next run is still parked.

- [ ] **Step 1: Write the failing tests** in `test/stages.test.mjs`:
  - `parkRunning labels and comments every running issue once` — two entries in `deps.runs`; fake `gh` records calls; expect for each: one `addLabel(…, 'agent:needs-human')` before one `comment` whose text matches `/The factory hit an error: boom/`; both entries `parked: true`. Calling `parkRunning` again adds no call.
  - `a run between sessions is parked too` — an entry with no stopper in `deps.stoppers`: still labelled and commented.
  - `a run the factory parked does not comment again` — `runItem` with a stage that throws after `parkRunning` marked its entry: expect zero `comment` and zero `addLabel(needs-human)` calls from `runItem`, and `removeLabel(…, 'agent:in-progress')` still called.
- [ ] **Step 2: Run** `node --test test/stages.test.mjs` — expected: FAIL, `parkRunning` is not exported.
- [ ] **Step 3: Implement** `parkRunning` and the `deps.runs` bookkeeping in `runItem`; in the catch, when `deps.runs.get(issueNumber)?.parked`, skip label, trigger drop and comment and return `{ outcome: 'parked', detail: reason }`.
- [ ] **Step 4: Fatal path in `factory.mjs`.** Order: `stopping = true; fatal = e.message;` → `parkRunning(deps, e.message)` → stoppers → wait for runs. The whole of it stays inside one `WRAP_UP_MS` race, then `killNow(1)`. Update the comment above it: the factory parks first, the 15 s bound and `recover()` cover what is left.
- [ ] **Step 5: Run** `node --test test/stages.test.mjs test/behavior/workflow.test.mjs` — PASS; then the load loop from Task 1, Step 2.
- [ ] **Step 6: JSDoc** on `parkRunning` (calls `gh`; never throws). Full checks, commit `"Park running issues before a fatal stop ends their sessions"`.

### Task 3: `gh api user` failing after a restart (reproduce first)

Done in an interactive session, not by the factory.

- [ ] **Step 1: Reproduce.** Run: `for i in $(seq 1 30); do node --test --test-concurrency=32 test/behavior/lifecycle.test.mjs test/behavior/implement.test.mjs test/behavior/rework.test.mjs 2>&1 | grep -E "^✖ Ctrl-C twice" && break; done`. On a hit, keep the factory output and the fake `gh` state (add a temporary `console.error` of `FAKE_GH_STATE` in the test; do not commit it).
- [ ] **Step 2: Find the cause.** Check, in order: a `.lock` file left beside `FAKE_GH_STATE` by a killed `gh` (`fakes/gh.mjs:29-40`); a `gh` child killed with the factory's process group (`killNow`); the fake's stderr lost on a signal exit.
- [ ] **Step 3: File one issue** with the cause, the fix's place and a test that reproduces it without load (for example a lock file left in place before the restart). If 30 tries never hit it, file nothing and say so; Task 4 still makes a recurrence fail in seconds with the output.

### Task 4: `until` fails at once when no factory runs any more

**Files:**
- Modify: `test/behavior/world.mjs:162-169`
- Test: `test/behavior/world.test.mjs`

- [ ] **Step 1: Write the failing tests** in `world.test.mjs`:
  - `until fails at once when the factory has exited` — a world whose settings make the factory fail at start (for example `baseBranch: 'missing'`); `w.start()`; `await f.exited`; then `assert.rejects(w.until(() => false, 1000, 'never'), /never: no factory is running \(it exited with 1\)/)` within 5 s (measure: elapsed < 5000).
  - `until still returns when the condition holds after the factory exited` — same world; `until(() => true)` resolves.
  - `until does not fail fast before any factory started` — a fresh world, no `start()`; `until(() => Date.now() > t0 + 300, 100, 'x')` resolves.
- [ ] **Step 2: Run** `node --test test/behavior/world.test.mjs` — expected: the first test times out after 2 min (FAIL).
- [ ] **Step 3: Implement.** In the loop, after `fn()` is false: when at least one factory was started (`outputs.length > 0`) and `running.size === 0`, check `fn()` once more, then throw `` `${what}: no factory is running (it exited with ${lastExit})\n--- factory output ---\n…` `` (same output tail as the timeout). Record `lastExit` in `start()`'s exit handler.
- [ ] **Step 4: Run** the whole behaviour suite: `node --test test/behavior/*.test.mjs` — PASS (restart tests in `lifecycle` and `stop` must still pass).
- [ ] **Step 5: Commit** `"Stop waiting once no factory runs any more"`.

### Task 5: As many test files at once as there are cores

**Files:**
- Modify: `package.json` (`scripts.test`) — protected, listed in the issue; the pull request is a draft.

- [ ] **Step 1: Measure today.** Run `time npm test` three times; note the median.
- [ ] **Step 2: Change** `--test-concurrency=16` → remove the flag (Node's default: cores − 1).
- [ ] **Step 3: Measure again** (three runs, median), and run the load loop from Task 1 once with `--test-concurrency=32` to check no test now relies on low load. Put both medians in the pull request.
- [ ] **Step 4: Commit** `"Run as many test files at once as the machine has cores"`.

Step 1 is done when 20 CI runs of `main` in a row need no rerun (count them from Task 5's merge; Step 2 does not wait for it).

---

## Step 2: one factory per test file

### Task 6: A shared world

**Files:**
- Modify: `test/behavior/world.mjs`
- Test: `test/behavior/world.test.mjs`

**Interfaces:**
- Produces: `w.pr(n?: number)` — with `n`, the pull request whose `headRefName` is `factory/issue-<n>`; without, as today.
- Produces: `w.claudeCalls(n?: number)` — with `n`, only calls whose `issue === n`.
- Produces: `f.output(n?: number)` — with `n`, only the lines that start with a time and `#<n> ` (and their indented continuation lines); without, as today.
- Produces: `export async function sharedWorld(opts): Promise<{ w: World, f: Factory }>` — `world(opts)` plus `w.start()`; settings default `maxParallel: 4`, `maxParallelChecks: 2` unless `opts.settings` says otherwise. The caller stops it in `after()` with `f.signal('SIGINT'); await f.exited; w.close()`.

- [ ] **Step 1: Write the failing tests** in `world.test.mjs`:
  - `in a shared world each issue reads only its own pull request, calls and output lines` — two issues, both scripted gate → implement → clean; after both are `agent:done`: `w.pr(a).number !== w.pr(b).number`; every `w.claudeCalls(a)` has `issue === a`; `f.output(a)` contains no `#<b> ` line.
- [ ] **Step 2: Run** — FAIL (`sharedWorld` not exported).
- [ ] **Step 3: Implement** the three filters and `sharedWorld`. Pick `maxParallel` / `maxParallelChecks` by measuring Task 7's file at 2/1, 4/2 and 8/4; keep the fastest that passes the load loop.
- [ ] **Step 4: Commit** `"Let a behaviour test file share one world and factory"`.

### Task 7–11: Convert one file each

One task (and one factory issue) per file, largest first: `implement.test.mjs`, `rework.test.mjs`, `tests-that-change.test.mjs`, `test-concerns.test.mjs`, `pr-body.test.mjs`. Each lists its file under `## Tests that change`.

**Recipe, the same for each file:**

- [ ] **Step 1: Sort its tests.** Shares the factory: starts the factory once, uses default or identical settings, checks only its own issue. Stays alone: stops or restarts the factory, counts across the world (`0 eligible`, stats, the live footer), or needs other settings. List both groups in the pull request.
- [ ] **Step 2: Measure** `time node --test test/behavior/<file>` (three runs, median).
- [ ] **Step 3: Convert** the sharing group into `describe('<file topic>', { concurrency: true }, () => { before(sharedWorld…); after(stop); test(…)… })`. Each test: its own `w.issue()`, `w.script(n, …)`, and only `w.item(n)`, `w.pr(n)`, `w.claudeCalls(n)`, `f.output(n)`, `factoryComments(w, n)`. Every assertion keeps its expected value; only the way it reaches its issue changes.
- [ ] **Step 4: Check** every test name is still there (`node --test <file> 2>&1 | grep -c "^  ✔"` equals the count before plus the alone group), the load loop passes, and the median from Step 2 dropped. Put both medians in the pull request.
- [ ] **Step 5: Commit** `"Share one factory in <file>"`.

Step 2 is done when `npm test` on CI is clearly faster than 138 s and no test lost an assertion.
