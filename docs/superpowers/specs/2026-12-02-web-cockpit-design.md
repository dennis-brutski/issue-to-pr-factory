# Web cockpit — design

Date: 2026-12-02 · Status: draft, for the owner's approval

## Why

A web page next to the terminal, to:

1. **watch runs live**: stage, session, steps, tokens and cost, more readable than the terminal;
2. **see history and stats**: past runs and what `stats.mjs` prints, as a page;
3. **control runs**: stop, retry, answer a stop, approve issues, approve setup for a protected change;
4. **change operating settings** without editing files.

The look is a dark "pipeline" cockpit. Claude Design makes the visual design, and we turn it into Vue.

## Goals

- One page, served by the running factory, on `127.0.0.1`, and, when `webHost` is set, over HTTPS in the home network for the owner's phone.
- Live view, inbox with actions, history, stats and settings for the **one target** the factory runs.
- Every action does what the owner does by hand today, with the same labels and comments, so GitHub stays the record.

## Non-goals

- Several targets in one page (one factory process runs one target, and one runs at a time).
- Reaching the page from the internet in any way, users, logins.
- Replacing the terminal view: it stays as it is.
- Budgets or cost caps beyond the existing `maxBudgetUsd`.
- Free editing of labels or issues.

## Anti-goals (a failure even if it works)

- **The page loosens confinement.** Code in the sandbox must not be able to use the page to approve, retry or change settings. Setup with `setupHosts: null` shares the host network (`lib/confine.mjs:72`) and can reach `127.0.0.1`, so a malicious install script could do that if the server trusted localhost.
- **Trust settings become editable from the browser.** Then whoever holds the token can run any command and open the sandbox.
- **An approval without reading.** ADR 0007's setup approval means the owner read the protected change. The page must show that diff before it offers the button.
- **Running the factory needs npm.** The factory itself stays on Node's standard library. Only the page's build uses npm.

## Constraints

- AGENTS.md rules apply: test first, a new `gh` call gets taught to the fake `gh` together with a contract test, JSDoc, plain wording.
- ADR 0002: the log text is the interface. The server derives the page's state from the same log lines `screen.mjs` reads, using `lib/look.mjs`, and adds no second event system.
- ADR 0006 changes: a `web/` folder may have its own npm dependencies, used to build the page. `factory.mjs` and `lib/` still import only Node's standard library, and the built page is served as static files.
- ADR 0007: a setup approval is an owner comment `approve protected setup <sha>` with the full sha.
- `package.json`, `config.mjs`, `targets/`, `docs/adr/` and `AGENTS.md` are protected. The owner makes those changes, or they go as drafts.

## Approaches considered

- **A. Vue 3 + Vite in `web/` with its own `package.json`. Chosen.** This is ordinary Vue with single-file components and hot reload. The cost is a build step and an npm dependency tree for the UI only.
- B. Vue without a build, from a vendored `vue.esm-browser.js`. There's no toolchain, but it's an uncommon way to write Vue, and editor help is poor.
- C. No framework (HTML and web components). This fits ADR 0006 as it stands, but it isn't Vue, and live state, history and charts get tedious by hand.

Svelte would have worked as well as Vue. Vue was kept because it suits reactive state that arrives over a stream.

## Decided

### Server

- Started by `factory.mjs`, on `127.0.0.1` with a fixed default port (setting `webPort`; `null` turns the page off).
- **Home network** (setting `webHost`: `null` by default, or `'lan'`, or a private IPv4 address; ADR 0011). A second listener, HTTPS only, serves the same page on that address and port, for the phone.
  - It refuses senders that are not private addresses before it reads anything.
  - Its certificate is self-signed, made with `node:crypto`, and kept in `~/.config/issue-to-pr-factory/cockpit/`.
  - Its cookie adds `Secure`. Each listener checks `Origin` against its own address.
  - The terminal prints the LAN link and the certificate's fingerprint.
  - Later, the Vue page shows the LAN link as a QR code ("Open on phone"), so the token is never typed.
- **Token:** see "Token and cookie" below.
- Serves `web/dist/` as static files, a JSON API and one SSE stream. Node standard library only (`node:http`).
- If `web/dist/` is missing, the factory still runs and the page says how to build it.

### API

**Layers**, split as the repo already does:

- `lib/cockpit.mjs`, pure: turns log lines into the page state, and decides what each action means (which label, which comment). No I/O, so it gets unit tests like the other decision modules.
- `lib/web.mjs`, thin adapter: `node:http`, token, routes. Calls `board`, `gh` and `cockpit.mjs`.
- `web/src/api.ts`: the only place in the Vue app that calls `fetch` or `EventSource`. Components never call them directly.

**One contract.** The shapes (`CockpitState`, `Run`, `InboxItem`, `Setting`, …) are JSDoc `@typedef`s in `lib/cockpit-types.mjs`. The factory type-checks against them (`checkJs`), and the Vue app's TypeScript imports the same file. A field the server changes fails the type check in `web/`. The routes are a table too, `CockpitApi`: each route's body and answer. The server's `cockpitRoutes` is typed from it, and the page's `call()` in `web/src/api.ts` reads the same table. No OpenAPI and no generator: a dozen endpoints do not need them.

**Endpoints**

```
GET    /api/events                 SSE: 'state' (the full state) on connect and on every change
GET    /api/inbox                  stopped items, ready issues, setup approvals
GET    /api/history                past runs
GET    /api/history/:issue         one run: sessions, steps, cost
GET    /api/stats
GET    /api/settings               every setting: value, source, editable
PATCH  /api/settings               { key: value }: editable keys only, checked as at startup
DELETE /api/settings/:key          back to the file's value
POST   /api/runs/:issue/stop
POST   /api/items/:n/retry         { answer?: string }
POST   /api/issues/:n/approve      { stage: 'implement' | 'explore' }
POST   /api/items/:n/approve-setup { sha }
```

- Errors are always `{ "error": "<one plain sentence>" }`. `401`: no valid token. `403`: wrong `Origin`. `409`: the situation changed, for example the sha is no longer the branch's head. `400`: a bad body, or a setting that cannot be changed from the page.
- The stream sends the **whole state** on every change, at most one push every ~250 ms. A handful of runs is a few KB. That is simpler than diffs and cannot drift.
- Development: `vite dev` forwards `/api` to the running factory, so hot reload works against live data.

### Token and cookie

The page can stop runs and approve changes. Code in the sandbox can sometimes reach `127.0.0.1` (setup with `setupHosts: null` shares the host network). So "it comes from this machine" cannot mean "it comes from the owner". The token is what proves the owner.

1. **At start**, the factory makes a random token, 32 bytes from `node:crypto`, new at every start. It lives only in memory and is never written to a file, a log or the run folder, so nothing in a sandbox can read it.
2. **The terminal prints** the link `http://127.0.0.1:<port>/?t=<token>`. The owner opens it.
3. **The first load** with a valid `?t=` answers with a cookie holding the token and a redirect to `/`, without the token. So the token leaves the address bar and the browser history.
4. **The cookie** is `HttpOnly` (the page's JavaScript cannot read it), `SameSite=Strict` (another website's request does not carry it) and `Path=/`. The browser sends it on every request, the SSE stream included. That is why it is a cookie: `EventSource` cannot send headers.
5. **Every request**, reads included, needs the cookie. Logs and diffs can hold things the sandbox must not see. Without it: `401` and a page that says "open the link from the terminal".
6. **Every write request** (POST, PATCH, DELETE) also needs an `Origin` header equal to the server's own address. A page from another website cannot send commands even if the browser gets that far.
7. **After a restart** there's a new token, the old cookie stops working, and the owner opens the new link from the terminal. The tokens are compared in constant time (`crypto.timingSafeEqual`).

What it does not protect against: a program running as the owner outside the sandbox can read the terminal. That program could already use `gh` as the owner, so the page adds no new risk there.

### Live data

- The SSE stream sends a full state when a page connects, then each new log line. The server folds the lines into state with the same rules as `look.mjs`: running runs, each run's stage, its sessions, the current step, tokens, cost and time since the last step.
- **Factory status:** running or halted with the error, the time to the next poll, the usage-limit wait with its reset time, check slots in use, and the startup warnings.
- **Queue:** issues with a trigger label that have not started, and what they wait for (poll, a free slot, usage wait).
- **Stuck signal:** time since the last step, against `sessionIdleMin`.
- The page shows "factory offline / reconnecting" when the stream drops.

### Actions (all owner actions, all on GitHub as today)

- **Stop:** `board.stop(issue)`, like `k` in the terminal.
- **Retry:** puts back the trigger label of the stage the stop comment names, and removes `agent:needs-human`.
- **Answer and retry:** posts the owner's text as a comment, then does a retry.
- **Approve issue:** adds `agent:implement` or `agent:explore` (two buttons, as `/factory-approve-issues` offers) to an issue that `lib/ready.mjs` lists as ready.
- **Approve protected setup:** shows the protected-file diff of the commit the stop names, then posts `approve protected setup <sha>` as an owner comment (ADR 0007). The page posts it as text without 🏭.
- Every action is written to the factory log, so the terminal and history show it.

### Settings

- **Shown:** every setting, with its effective value and where it comes from (default, target, `local.mjs` or the page).
- **Editable on the page:** `pollSec`, `maxParallel`, `maxParallelChecks`, `model`, `gateModel`, `simpleModel`, `turns`, `sessionIdleMin`, `sessionTimeoutMin`, `checkTimeoutMin`, `maxBudgetUsd`, `confidenceThreshold`. Saved to a gitignored `local.web.json`, applied after `local.mjs`. Each value can be reset. The same checks as at startup apply, for example `sessionIdleMin` must stay above `commandMaxMin`.
- **File only** (shown with "change in `<file>`"): `setup`, `checks`, `heldOutChecks`, `heldOutDir`, `testFiles`, `setupHosts`, `env`, `runtimeRead`, `sandboxRead`, `setupWrite`, `protectedFiles`, `protectedDirs`, `testDirs`, `testSupport`, `owner`, `triggers`, `states`, `autoMerge`, `remoteUrl`, `runDir`. The server refuses these, whatever the page sends.

### Observability

Checked against three research notebooks on agent pipelines and software factories. The factory already guards some of what they list: weakened tests and protected files (`lib/brakes.mjs`, `lib/verify.mjs`, ADR 0003), how each pull request was built (the pull request footer), and contention between check runs (`maxParallelChecks`). Others do not fit: cost counted twice by `--resume`, because the factory does not use `--resume`.

**First version.** The data is already in logs, labels and comments.

- **Denied tool calls.** `permission_denials`, already counted in `lib/usage.mjs` and shown as `N denied` on the session-ended line. Shown per session and per run. A session can end "successfully" although its tools were refused.
- **Tokens and cost per run, live**, added up from the session-ended lines (`· 12k in (80% cached) · 3.4k out · ≈ $0.42`). The screen already reads cost from that line (ADR 0002).
- **Gate confidence** next to each issue: in the inbox (a "not clear enough" stop names it), and in history from the gate session's log. It is not in a log line, and step 2 adds none.
- **Rework count** per issue (×N), from the factory's rework comments (`isRework` in `lib/comments.mjs`), in the inbox and history.
- **Why runs stop, by cause**, in stats: failed checks, brakes, not clear enough, setup, conflict, usage limit, crash. Read from the stop comments with the reasons in `lib/comments.mjs`, as `stats.mjs` counts them.
- **Waiting for the owner vs. machine time**, in stats and per run. The hours an item had `agent:needs-human` are counted apart from agent and check time, so "time per issue" does not mostly measure how fast the owner answers. Comes from the item's label events (a new `gh` call, taught to the fake).

**Later.** Each needs new collection or matching.

- **Pull requests that came back:** factory pull requests later reverted, or followed by a fix issue. This is the one number that says whether the checks are strict enough.
- **Outcomes by factory version:** stats grouped by the `factory` commit in each pull request's footer, to see whether a prompt change helped.
- **A loop signal:** the same step several times in a row in one session (`npm test` again and again), shown before the idle or turn limit stops it.
- **Context fill and compaction per session:** how full the model's context is and whether it was compacted. That explains late turns that slow down or forget the issue. Whether the event stream reports compaction reliably is not checked yet.

### Pages

```
┌ status bar: running · next poll 1:12 · usage ok · checks 1/1 · 2 warnings ┐
├ Runs ────────┬─ #412 implement ──────────────────────────── [Stop] ───────┤
│ ● #412 impl  │  explore ✓ → implement ● → review → merge                 │
│ ● #415 rev   │  sessions: gate ✓ implement ● 42m · last step 12s ago     │
│ ◌ #420 queue │  tokens in / cached / out · cost · tool calls             │
│──────────────│───────────────────────────────────────────────────────────│
│ Inbox (3)    │  activity: ✓ Read lib/x.mjs  ✓ Bash npm test  …           │
│ History      │                                                           │
│ Stats        │                                                           │
│ Settings     │                                                           │
└──────────────┴───────────────────────────────────────────────────────────┘
```

- **Live:** the layout above. The stage ring or row shows our four stages, with the sessions of the current one inside it.
- **Inbox:** stopped items (reason, Retry, Answer and retry), ready issues (Approve), setup approvals (diff, then Approve).
- **History:** past runs from `runs/<target>/logs/`. One run shows its sessions, steps, cost and outcome. Links to the issue, pull request and branch everywhere.
- **Stats:** the numbers `stats.mjs` prints, as charts over time, from the same counting functions. Its `gh` answers are cached for a few minutes, so opening the page does not hit GitHub each time.
- **Settings:** above.

### Steps (each one mergeable)

1. ADR changes: ADR 0006 amended for `web/`, a new ADR for the page server (localhost, token, `Origin`, what is editable). The owner's change.
2. Server, token and SSE with the state built from log lines, plus a bare page. Behaviour test: the real factory with the fake `gh`, a client reads the stream and is refused without the token.
3. Vue app in `web/` with the live view and status bar, from Claude Design's design (the owner makes it with Claude Design before this step; the page list and sketch above are its brief).
4. Inbox and the actions, with each new `gh` call taught to the fake `gh` and given a contract test.
5. History and stats.
6. Settings.

## Left to the builder

- The fields of each shape in `lib/cockpit-types.mjs`.
- The default port.
- Which page settings apply at once and which at the next start; the page says which.
- Vue details: router, state store (Pinia or plain `reactive`), chart library, TypeScript or not, how lint and tests run for `web/` in CI.
- How the inbox finds ready issues and pending setup approvals. Reuse what `ready.mjs`, `stops.mjs` and the two skills already do.

## Later (not in these steps)

Branch diff and the verify verdict for a running run, the full session transcript, browser notifications, pausing new runs, search and filters in history, closing or leaving an issue from the inbox, and the observability items under "Later" above.
