# Cockpit API (spec steps 4–6, server side) — Implementation Plan

> **For agentic workers:** each task below is one factory issue. Its section is the issue text. Steps use the repo's rules (AGENTS.md): test first, JSDoc on exports, plain wording.

**Goal:** Everything the cockpit page needs from the server for the inbox, the actions, history, stats and settings, as JSON routes, before the Vue page exists.

**Architecture:**
- Task 1 adds a small route table to `lib/web.mjs`: `startWeb({ …, routes })`.
- Each later task adds one pure module (the decision, no I/O) and one or two routes, wired in `factory.mjs` with the real `gh`, `board`, `cfg` and `ws`.
- The bare page stays as it is. The Vue page will call these routes later.

**Tech Stack:** Node 26 standard library, `gh` through `lib/github.mjs`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-web-cockpit-design.md` ("API", "Actions", "Settings", "Observability"), ADR 0011.

## Order and why

Task 1 lays the routes that everything else uses. After it, two tracks run side by side (`## Depends on`, with `maxParallel: 2`):

```
#402 → 1 routes and stop ─┬─ 2 inbox → 3 retry, answer, approve → 4 setup approval
                          └─ 5 history → 6 stats → 7 settings
```

- Each track depends on its own data: retry and approve read the inbox, setup approval uses the inbox's `setup` list, and stats use history's `runsOf`, `waitsOf` and `listLabelEvents`.
- Settings stays at the end of the history track, so at most two tasks run at once.
- Both tracks add lines to the same files: the route table in `lib/cockpit-api.mjs`, `lib/cockpit-types.mjs`, the wiring in `factory.mjs` and `test/cockpit-api.test.mjs`. So the second of two parallel merges may stop with "conflicts with base". The owner then sets `agent:merge`.

Issues: Task 1 #405, Task 2 #406, Task 3 #407, Task 4 #408, Task 5 #409, Task 6 #410, Task 7 #411.

## Not in this plan, done by hand first or later

- **The Vue app in `web/`** (spec step 3). Agents have no network, so they cannot make `web/package-lock.json`. The owner (with Claude, by hand) sets up `web/` and its lockfile. The owner also adds the `web/` build and checks to `.github/workflows/ci.yml` (the factory never pushes workflow changes) and to `targets/issue-to-pr-factory.mjs` (local, gitignored). Then Vue issues follow the Claude Design result.
- **The "Later" observability items** in the spec (pull requests that came back, outcomes by factory version, the loop signal, context fill).
- **The QR code** ("Open on phone"): it is drawn by the Vue page from `GET /api/access` (task 7).

## Global constraints (every task)

- `lib/` and `factory.mjs` import only Node's standard library.
- Every route goes through `gate` (token cookie; writes also need `Origin`). The new code never weakens it.
- Errors are `{ "error": "<one plain sentence>" }`:
  - `400`: a bad body or a value that is not allowed;
  - `404`: an unknown item;
  - `409`: the situation changed (the item is no longer stopped, the sha is not the one stopped on);
  - `502`: `gh` failed. Its message is cut to 300 characters, and the token never appears in it.
- Every action is logged with `log`, in the shape `#<n> cockpit: <what>`, so it shows in the terminal and in the cockpit's own state.
- Every new `gh` call is taught to `test/behavior/fakes/gh.mjs`, with a contract test in `test/behavior/fake-gh.test.mjs` (AGENTS.md rule 3).

## Review focus

1. **A double click** sends an action twice. Retry and approve must be idempotent: a second call on an item that is already retried or approved is `409` with a plain message, and it never adds a second comment.
2. **The page is stale.** The item changed on GitHub after the page loaded. Each action re-reads the item from GitHub before it acts, and answers `409` when the item no longer waits.
3. **A body that is too big or not JSON.** Over 64 KB, or not JSON → `400`. The server never reads an unbounded body.
4. **`gh` fails half-way** (the comment is posted, the label removal fails). The answer is `502` and says which part was done. A retry of the same action then does only the rest.
5. **Settings written while the factory reads them.** `local.web.json` is written atomically (temp file and rename), and a broken file at start is a plain error, never a crash with a stack.

---

## Task 1: Routes for the cockpit API, and the Stop action

### Depends on

- #402

### Problem

The cockpit server answers only the page files and the live stream. The page needs JSON routes for its actions and data, and the first action is Stop: what `k` does in the terminal.

### What to build

- **New `lib/web-routes.mjs`, pure:**
  - `match(method, path, routes)` returns `{ handler, params } | null`. `routes` is an object whose keys look like `'POST /api/runs/:issue/stop'`. A `:name` part matches one path segment of digits only. `params` holds numbers.
  - `readJson(text)` returns `{ ok: true, value } | { ok: false, error }`. An empty body counts as `{}`.
- **`lib/web.mjs`:**
  - `startWeb` takes an optional `routes`. After `gate`, a request whose method and path match is handled by the route. The request body (writes only, at most 64 KB, `content-type: application/json` required, else `400`) is read and passed in.
  - A handler gets `{ params, body, query }` and returns `{ status, body }`, sent as JSON.
  - A handler that throws → `500 { error: 'the cockpit hit an error; see the terminal' }`, and the error is logged.
  - Unknown `/api/` paths stay `404`. `/api/events` stays as it is.
- **New `lib/cockpit-api.mjs`:** `cockpitRoutes(deps)` returns the routes object. `deps` is `{ cfg, gh, board, log, ws }` (what each later task needs). This task adds `'POST /api/runs/:issue/stop'`:
  - `board.stop(issue)` true → `200 { stopped: issue }` and `log('#<n> cockpit: stopped')`;
  - false → `409 { error: '#<n> has no session running' }`.
- **`factory.mjs`:** pass `routes: cockpitRoutes({ cfg, gh, board, log, ws })` to `startWeb`.
- **Type:** add `CockpitRoute` to `lib/cockpit-types.mjs`, as a typedef of the handler.

### Acceptance criteria

- `test/web-routes.test.mjs`, new:
  - `match` finds `POST /api/runs/12/stop` with `{ issue: 12 }`;
  - it rejects `/api/runs/abc/stop`, `/api/runs/12/stop/x`, and the wrong method;
  - `readJson` takes `''`, `'{"a":1}'`, `'not json'` and `'[1'`.
- `test/web.test.mjs`, new cases, with a `routes` object of fakes:
  - a matching POST with the cookie, `Origin` and JSON body reaches the handler with the parsed body;
  - without `Origin` → 403, before the handler;
  - a 70 KB body → 400;
  - a body that is not JSON → 400;
  - `text/plain` → 400;
  - a throwing handler → 500 with the plain message;
  - an unknown `/api/x` → 404.
- `test/cockpit-api.test.mjs`, new: the stop route with a fake board, both answers, and the log line.
- `test/behavior/web.test.mjs`, new case: during a scripted session, `POST /api/runs/<n>/stop` → 200, and the run parks with `stopped by you`, as `k` does.
- `npm test`, `npm run lint` and `npm run typecheck` pass.

---

## Task 2: The inbox, as JSON

### Depends on

- Task 1

### Problem

The page's inbox needs everything that waits for the owner in one answer: stopped items, issues ready to approve, and setup approvals. Today this is spread over `stops.mjs` and `ready.mjs`, which print JSON for the skills.

### What to build

- **New `lib/inbox.mjs`, pure:** `inbox({ candidates, openIssues, cfg })` returns `{ stopped: Stopped[], ready: Ready[], setup: Setup[] }`.
  - `candidates` is what `gh.listCandidates(cfg)` gives, and `openIssues` is what `gh.listOpenIssues(cfg)` gives.
  - **`stopped`:** built from `inboxOf` in `lib/stops.mjs` (reuse, do not copy), each entry extended with:
    - `label`: `stopLabel(stop)` from `lib/comments.mjs`, or `null` for a hand-set label;
    - `at`;
    - `stage`: from the stop heading `(<stage>)`, or `null`;
    - `confidence` and `needs`: numbers from a "not clear enough" stop (`confidence 55 of 100, needs 70`), else `null`;
    - `reworks`: the number of the owner's comments on the item for which `isRework` is true;
    - `draft`: true when `stopLabel` is `protected files (draft)`.
  - **`ready`:** the open issues with no reason from `readiness` (`lib/ready.mjs`), in `sortReady` order, each `{ number, title, url, priority, effort, body }`. `body` is cut to 600 characters.
  - **`setup`:** stopped entries whose label is `protected files (before setup)`, each with `sha` (the 40-hex sha the stop names, from the `approve protected setup <sha>` line it quotes) and `files` (the list lines of the stop). They stay in `stopped` too.
- **Route** `'GET /api/inbox'` in `lib/cockpit-api.mjs`. It calls both `gh` lists in parallel and caches the answer for 15 s, so several open pages do not each hit GitHub. A `gh` error → 502.
- **Types** `Stopped`, `Ready`, `Setup` and `Inbox` in `lib/cockpit-types.mjs`.

### Acceptance criteria

- `test/inbox.test.mjs`, new, with real stop texts made by `stopped(...)` and `reasons` from `lib/comments.mjs` (not typed out by hand):
  - a check failed: label, stage and `confidence: null`;
  - not clear enough (confidence 55, needs 70): `confidence: 55, needs: 70`;
  - two rework comments: `reworks: 2`;
  - a draft;
  - a protected-before-setup stop (from `lib/verify.mjs`'s text shape, with `approveSetup(sha)`): it is in both `stopped` and `setup`, with that sha and its files;
  - a hand-set label: `label: null`;
  - ready issues are in `sortReady` order, and one held back by `readiness` is left out.
- `test/cockpit-api.test.mjs`, new cases: `GET /api/inbox` with fake `gh` lists; a second call within 15 s does not call `gh` again; a `gh` error → 502.
- `npm test`, `npm run lint` and `npm run typecheck` pass.

---

## Task 3: Retry, answer and retry, approve an issue

### Depends on

- Task 2

### Problem

From the inbox, the owner needs to retry a stopped item, answer it and retry, and approve a ready issue, doing exactly what they do by hand on GitHub today.

### What to build

In `lib/cockpit-api.mjs`, with a pure helper `plan(action, item, cfg)` in new `lib/cockpit-actions.mjs`. It returns the list of GitHub steps to take (`{ comment?: string, add?: string[], remove?: string[] }`) or `{ refuse: '<plain reason>' }`.

- **`'POST /api/items/:n/retry'`, body `{ answer?: string }`:**
  - re-read the item with `gh.listCandidates(cfg)`;
  - if it does not carry `agent:needs-human`, answer `409 '#<n> is not waiting for you'`;
  - with a non-empty `answer` (at most 20 000 characters, else 400), post it with `gh.comment` first, as it is, without the 🏭 mark (the run reads the owner's comments since the stop);
  - remove `agent:needs-human`;
  - when the stop is an implement draft (`stopLabel` `protected files (draft)` and stage `implement`), also add `agent:implement` first, as the stop text says;
  - answer `200 { retried: n }` and log `#<n> cockpit: retried` (`, with an answer` when there was one).
- **`'POST /api/issues/:n/approve'`, body `{ stage: 'implement' | 'explore' }`:**
  - re-read with `gh.listOpenIssues(cfg)`;
  - the issue must be open and pass `readiness` (else `409` with its reason);
  - add `cfg.triggers[stage]`;
  - another stage value → 400;
  - answer `200 { approved: n, stage }` and log `#<n> cockpit: approved for <stage>`.
- **Half done:** when the comment was posted but the label change failed, answer `502 { error: 'posted your answer, but could not remove agent:needs-human: …' }`. A second retry without an answer then only changes the labels.

### Acceptance criteria

- `test/cockpit-actions.test.mjs`, new:
  - `plan` for a plain retry, a retry with an answer, an implement-draft retry (adds `agent:implement` before removing needs-human), and an item not waiting (refuse);
  - approve implement and approve explore;
  - approve for an issue `readiness` holds back (refuse with that reason);
  - an unknown stage.
- `test/cockpit-api.test.mjs`, new cases with a fake `gh` that records calls:
  - the calls happen in the order the plan says;
  - double retry → second is 409, one comment only;
  - a 20 001-character answer → 400;
  - a failing `removeLabel` after the comment → 502 with "posted your answer";
  - the log lines.
- `test/behavior/web.test.mjs`, new case: a stopped issue in the fake GitHub; `POST /api/items/<n>/retry` with an answer → the fake shows the comment and no `agent:needs-human`, and the next poll runs the issue again.
- No new `gh` command (these reuse `comment`, `addLabel`, `removeLabel`, `listCandidates` and `listOpenIssues`).
- `npm test`, `npm run lint` and `npm run typecheck` pass.

---

## Task 4: Setup approval with the protected diff

### Depends on

- Task 3

### Problem

A branch that changes protected files gets no setup with network until the owner has read the change and approved that exact commit (ADR 0007, ADR 0010). The page must show the diff of the protected files only, and then post the approval comment. The branch is local (not pushed), so the diff can only come from the factory's own clone.

### Protected files that change

- `lib/workspace.mjs`: a new read-only method `protectedDiff`. The factory's git runs confined (ADR 0005), and every git call goes through this file.

### What to build

- **`lib/workspace.mjs`:** `protectedDiff(dir, sha, paths)` returns the unified diff of `paths` (files and folders) between the merge base with `origin/<base>` and `sha`, as text, at most 200 KB. Over that, it ends with a line `… diff cut at 200 KB`.
  - It uses the file's existing confined `git` helper.
  - It changes nothing in the worktree. A sha the clone does not have → `null`.
  - Add it to the object `workspace()` returns, and to `test/fakes/workspace.mjs` (a test checks both have the same methods).
- **`lib/cockpit-api.mjs`:**
  - `'GET /api/items/:n/setup-diff'`: the item must be in the inbox's `setup` list (task 2's `inbox`, re-read) → `200 { sha, files, diff }`. `paths` are `cfg.protectedFiles` and `cfg.protectedDirs` plus `BUILT_IN_FILES` and `BUILT_IN_DIRS` from `lib/brakes.mjs`. Import them, do not copy them. Else 404.
  - `'POST /api/items/:n/approve-setup'`, body `{ sha }`:
    - `sha` must equal the one the newest stop names (else `409 'the branch moved; read the new diff first'`);
    - if `setupApprovals` (`lib/comments.mjs`) already holds it → `409`;
    - post `approveSetup(sha)` as the comment;
    - remove `agent:needs-human`;
    - log `#<n> cockpit: approved setup for <sha 7>`.
- The page will enable its button only after the diff was read (the design brief). The server does not check that, and says so in a comment.

### Acceptance criteria

- `test/workspace.test.mjs`, new cases, with a real temp repo (`tempDir()`) and the confined runner as the other workspace tests use it:
  - a branch that changes `package.json` and `src/a.js` → the diff holds `package.json` only;
  - an unknown sha → `null`;
  - a 300 KB change → cut, with the line;
  - the worktree is unchanged afterwards (`git status --porcelain` is empty).
- `test/cockpit-api.test.mjs`, new cases:
  - the diff route for a setup item and for one that is not;
  - approve with the right sha → the exact comment text `approve protected setup <sha>`, the label removed, and the log;
  - a wrong sha → 409;
  - already approved → 409, no second comment.
- `test/behavior/web.test.mjs`, new case: a run stops before setup on a protected change; `GET …/setup-diff` shows the change; `POST …/approve-setup` with that sha → the next run runs setup.
- `npm test`, `npm run lint` and `npm run typecheck` pass. The pull request is a draft because of `lib/workspace.mjs`, as AGENTS.md rule 4 says.

---

## Task 5: History of past runs

### Depends on

- Task 1

### Problem

The page's History shows past runs, and one run's sessions and factory steps with their times, usage and outcome. The data is in `runs/<target>/logs/issue-<n>/`: one JSON file per session (`<ms>-<seq>-<name>.json`, `lib/sessions.mjs`) and `steps.jsonl` (`{ step, start, ms, ok }`, `stepTime` in `lib/run.mjs`).

### What to build

- **`lib/sessions.mjs`:** `issueLog(dir)` returns `{ sessions: { name, seq, at, usage, confidence }[], steps: { step, start, ms, ok }[] }`, or `null` when there is no folder.
  - `confidence` is the gate session's `structured_output.confidence` from the result line (`resultOf` in `lib/usage.mjs`), else `null`.
  - A bad `steps.jsonl` line is skipped.
  - It reuses `logsIn`, `readLog`, `usageOf` and `resultOf`.
- **New `lib/history.mjs`, pure:**
  - `runsOf(issue, log)` splits one issue's sessions and steps into runs. A run starts at each session with `seq` 1. Steps belong to the run whose time span holds their `start`.
  - Each run is `{ issue, index, startedAt, endedAt, sessions, steps, usage }`, with `usage` added up by `addUp`.
  - `historyList(logsDir)` gives every issue's runs, newest first, each without its sessions and steps, plus `sessionCount` and `stepCount`.
- **Outcome**, from GitHub: `outcomeOf(run, comments, owner)` in `lib/history.mjs`, pure.
  - It reads the owner's first factory comment after the run's start and before the next run's start: a pull request comment → `{ kind: 'pull request', url }`, a stop → `{ kind: 'stopped', label: stopLabel(body) }`, a write-up → `{ kind: 'write-up' }`, none → `{ kind: 'unknown' }`.
  - A pull request's draft reasons are not read here.
- **Owner wait:** `waitsOf(events, issue)` in `lib/history.mjs`, pure. It returns the spans `{ from, to | null }` during which the item carried `agent:needs-human`, from its label events. The events come from a **new `gh` call** `listLabelEvents(cfg)` in `lib/github.mjs`:
  - `gh api --paginate repos/<repo>/issues/events?per_page=100` with a `--jq` that keeps only `labeled` and `unlabeled` events of `cfg.states.needsHuman`, as `{ issue, event, at }`;
  - teach it to `test/behavior/fakes/gh.mjs`, and add a contract test in `test/behavior/fake-gh.test.mjs`. The fake records `labelEvents` only when a label is added (`{ label, actor, at }`). Add one line to its label removal that records the removal in a new list on the item, `labelRemovals` (`{ label, actor, at }`), so no existing line changes and `timelineItems` stays as it is. Items made elsewhere in the fake may lack the list, so read it as `i.labelRemovals ?? []`. The new command returns both kinds in this shape (`event: 'labeled' | 'unlabeled'`).
- **Routes:**
  - `'GET /api/history'`: `historyList`, with each run's outcome (one `listAllIssueComments` call, cached 60 s), filtered by `?stage=` and `?outcome=` when given;
  - `'GET /api/history/:issue'`: that issue's runs in full, each with its outcome and with `waits` (from `listLabelEvents`, cached 60 s). An issue with no logs → 404.

### Acceptance criteria

- `test/sessions.test.mjs`, new cases for `issueLog`, with fixture files written to a `tempDir()`: two runs (`seq` 1, 2, 1, 2, 3), a gate log with `structured_output.confidence: 82`, an unreadable session file, and `steps.jsonl` with one broken line.
- `test/history.test.mjs`, new:
  - `runsOf` splits at `seq` 1 and places the steps by time;
  - `outcomeOf` for a pull request comment, a stop, a write-up, nothing, and a comment by someone else (ignored);
  - `waitsOf` for labeled then unlabeled, labeled twice, and still labeled (`to: null`).
- `test/behavior/fake-gh.test.mjs`, new contract test: `listLabelEvents` returns the needs-human events of the fake.
- `test/cockpit-api.test.mjs`, new cases: both routes with fixtures and fake `gh`, the filters, and 404.
- `npm test`, `npm run lint` and `npm run typecheck` pass.

---

## Task 6: Stats, as JSON

### Depends on

- Task 5

### Problem

The page's Stats show what `stats.mjs` prints, over time: pull requests by outcome, why runs stop, cost, rework, and machine time against time waiting for the owner.

### What to build

- **New `lib/stats-data.mjs`, pure:** `statsOf({ prs, comments, sessions, waits, cfg, since, until, now })` returns:
  - `totals`: `{ pullRequests, merged, stops, costUsd, medianToPrMs }`;
  - `pullRequestsByDay`: `[{ day: 'YYYY-MM-DD', merged, open, draft, closedUnmerged }]`;
  - `stopsByCause`: the `[label, count]` pairs of `groupStops`, as `{ label, count }`;
  - `costByDay`: `[{ day, costUsd }]`;
  - `rework`: `{ issues, reworked }`, where reworked means issues with more than one implement or review run, or a rework comment;
  - `timeByWeek`: `[{ week: 'YYYY-Www', machineMs, waitingMs }]`. Machine time is the sum of the runs' spans (task 5's `runsOf`). Waiting is the sum of the needs-human spans (`waitsOf`), clipped to the period.

  It reuses `countPullRequests` and `groupStops` from `stats.mjs`, `stopLabel` and `isRework` from `lib/comments.mjs`, and `addUp`. Move nothing out of `stats.mjs`; import from it. Days and weeks are local time.
- **Route** `'GET /api/stats?days=30'` (`days` from 1 to 365, default 30, else 400). It uses `listAllPullRequests`, `listAllIssueComments`, `readSessions` and `listLabelEvents`, all cached for 5 minutes per `days`.

### Acceptance criteria

- `test/stats-data.test.mjs`, new, with small fixed fixtures and a fixed `now`:
  - every field above;
  - a pull request outside the period is left out;
  - a wait that started before the period is clipped;
  - days with nothing are present with zeros;
  - the median of an even and an odd count.
- `test/cockpit-api.test.mjs`, new cases: the route with fakes, `days=0` and `days=abc` → 400, and the cache (one `gh` call for two requests).
- `npm test`, `npm run lint` and `npm run typecheck` pass.

---

## Task 7: Settings and access

### Depends on

- Task 6

### Problem

The page shows every setting with its value and where it comes from, and lets the owner change the operating ones (ADR 0011). It also needs the access facts for "Open on phone": the links, and the certificate fingerprint.

### What to build

- **The editable keys, in one place:** `EDITABLE` in `lib/settings.mjs`. It holds `pollSec`, `maxParallel`, `maxParallelChecks`, `model`, `gateModel`, `simpleModel`, `turns`, `sessionIdleMin`, `sessionTimeoutMin`, `checkTimeoutMin`, `maxBudgetUsd` and `confidenceThreshold`. For each one, it gives the type check and whether it applies now (`live: true`) or at the next start. `maxParallelChecks` is not live (its slots are made once in `factory.mjs`). The others are live, because they are read from `cfg` at each poll or session.
- **`lib/settings.mjs`:**
  - `checkSettings(cfg)` is the existing checks of `loadSettings` (`maxParallelChecks`, `sessionIdleMin > commandMaxMin`) moved into one exported function that `loadSettings` calls. It gives the same messages, so existing tests do not change.
  - `loadSettings` reads a gitignored `local.web.json` in the factory folder as the **last** layer, after the target file, so a page change wins. A broken file throws `local.web.json is not valid JSON: …`. A key that is not in `EDITABLE` throws `local.web.json may only set: …`.
  - `sourcesOf(...)` gives, for each key, which layer set it: `default`, `config`, `local`, `target` or `page`.
- **`.gitignore`:** add `local.web.json`.
- **Routes:**
  - `'GET /api/settings'`: every key of the effective `cfg`, without `local` and without functions, as `{ key, value, source, editable, live }`. Values of `env` are shown as `"…"` (they may hold secrets); only the keys are shown.
  - `'PATCH /api/settings'`, body `{ key: value, … }`:
    - only `EDITABLE` keys (else `400 '<key> can only be changed in the file'`);
    - type checks, then `checkSettings` on the result;
    - write `local.web.json` atomically (temp file and rename);
    - set the live keys on the running `cfg` object;
    - answer the new list, with `restartNeeded: [keys]`;
    - log `cockpit: set <key> to <value>`.
  - `'DELETE /api/settings/:key'`: the key path is not digits, so extend `match` from task 1 with `:key` for `[A-Za-z]+`. It removes the key from `local.web.json` and puts the file's value back on the running `cfg`.
  - `'GET /api/access'`: `{ local: url, home: lanUrl | null, homeLink: lanLink | null, fingerprint | null }` from #402's `startWeb` result and certificate. `homeLink` holds the token (for the QR code), and the cookie already proves the caller holds it.

### Acceptance criteria

- `test/settings.test.mjs`, new cases:
  - `local.web.json` wins over the target;
  - a broken file and a key that is not allowed → the messages above;
  - `sourcesOf` for each layer;
  - `checkSettings` gives the same messages as before;
  - no existing case changes.
- `test/web-routes.test.mjs`, new cases for `:key`.
- `test/cockpit-api.test.mjs`, new cases:
  - GET hides `env` values;
  - PATCH of a live key changes the running `cfg` and the file;
  - PATCH of `maxParallelChecks` → `restartNeeded`;
  - PATCH of `setup`, `autoMerge`, `webHost` or `owner` → 400 and no file change;
  - PATCH breaking `sessionIdleMin > commandMaxMin` → 400 with that message;
  - DELETE restores the value;
  - the file write is atomic (no partial file when the write fails);
  - `GET /api/access` with and without the home network.
- `npm test`, `npm run lint` and `npm run typecheck` pass.
