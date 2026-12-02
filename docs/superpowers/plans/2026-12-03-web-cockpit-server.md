# Web cockpit, steps 1–2: decisions and server — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The factory serves a token-protected page on `127.0.0.1` that shows its live state over SSE. The two ADRs that allow it come first.

**Architecture:** Pure modules decide: `lib/web-auth.mjs` (token, cookie, Origin) and `lib/cockpit.mjs` (log lines → state, ADR 0002). `lib/web.mjs` is the thin `node:http` adapter. `factory.mjs` feeds every log line to the state and starts the server when `webPort` is not `null`. The page in this step is a bare HTML file built into `lib/web.mjs`. Vue comes in step 3.

**Tech Stack:** Node 26 standard library only (`node:http`, `node:crypto`, `node:fs`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-web-cockpit-design.md`

**Out of these steps:** the rest of the spec's "Observability" section (gate confidence, rework count, stops by cause, owner wait time) comes with the inbox, history and stats in steps 4 and 5.

## Global Constraints

- `lib/` and `factory.mjs` import only Node's standard library (ADR 0006).
- Server listens on `127.0.0.1` only.
- Token: 32 random bytes from `node:crypto`, new each start, held in memory only. Never written to a file, a log line or the state.
- Cookie: `cockpit=<token>; HttpOnly; SameSite=Strict; Path=/`.
- Every request needs the cookie (reads too). Writes (POST, PATCH, DELETE) also need `Origin` equal to `http://127.0.0.1:<port>`.
- Errors are `{ "error": "<one plain sentence>" }`. `401` means no valid token, `403` a wrong Origin.
- SSE: event `state` with the full state on connect, then on change, at most one push every 250 ms.
- `webPort` default `null` (page off), kept in `DEFAULTS` in `lib/settings.mjs` (not in the protected `config.mjs`). `0` means a free port, which is what tests use.
- AGENTS.md: test first, JSDoc on exports, plain wording, commits with no trailers.
- `docs/adr/` and `AGENTS.md` are protected: task 1 is the owner's change, made with the owner in this session.

## Review Focus

1. **The port is already taken** (a second factory, another program). The factory should log `warning: cockpit could not start: …` and keep running. → test in Task 4, wiring in Task 5.
2. **A browser closes the stream** while state keeps changing. The server drops that client and never crashes writing to a closed response. → test in Task 4.
3. **A path that leaves `web/dist/`** (`/../local.mjs`, `/%2e%2e/local.mjs`) gets `404`, never the file. → test in Task 4.
4. **The token leaks** into the log, the state or the stream. The link is printed straight to the terminal, never through `log`. → test in Task 5.
5. **A strange `Cookie` header** (several cookies, a cookie with the right name and wrong value, no `=`) never counts as logged in and never throws. → test in Task 2.

---

### Task 1: Record the decisions (done by hand with the spec, not by the factory)

**Files:**
- Modify: `docs/adr/0006-development-tools-may-be-dev-dependencies.md`
- Create: `docs/adr/0011-a-local-page-shows-and-steers-the-factory.md`
- Modify: `GLOSSARY.md`

- [ ] **Step 1: Amend ADR 0006.** Add `· Amended by [ADR 0011](0011-a-local-page-shows-and-steers-the-factory.md)` to its status line. Add one Decision bullet: "The page in `web/` (ADR 0011) has its own `package.json` and may depend on npm packages to build. The factory serves the built files and never imports them." Leave every existing line as it is.
- [ ] **Step 2: Write ADR 0011** in the house format (`# 11. …`, `Date: 2026-12-03 · Status: accepted`, Context, Decision, Consequences, "Considered and not taken"). Content comes from the spec's "Server", "Token and cookie" and "Settings" sections:
  - localhost only;
  - the token and cookie rules from Global Constraints, and why: setup with `setupHosts: null` shares the host network (`lib/confine.mjs:72`), so "from this machine" does not prove "from the owner";
  - page actions do the same as the owner's labels and comments on GitHub;
  - the setup approval shows the protected diff first (ADR 0007);
  - only operating settings can be edited, saved to `local.web.json`. The trust settings are refused by the server.
  - Considered and not taken: trusting localhost without a token, a token in the URL kept for good, Vue without a build, no framework, editing `targets/` from the page.
- [ ] **Step 3: Add `**cockpit**`** to `GLOSSARY.md`: "the local web page the factory serves when `webPort` is set (`lib/web.mjs`): live runs and, later, inbox, history, stats and settings. Opened only through the link the terminal prints (ADR 0011)."
- [ ] **Step 4: Run** `node --test test/docs.test.mjs`. Expected: PASS, with every link pointing to a file that exists.
- [ ] **Step 5: Commit** `git commit -m "Record the decision for a local web page"`

### Task 2: Token, cookie and Origin (`lib/web-auth.mjs`, pure)

**Files:**
- Create: `lib/web-auth.mjs`
- Test: `test/web-auth.test.mjs`

**Interfaces:**
- Produces:
  - `newToken(): string`: 64 hex characters (`randomBytes(32)`).
  - `COOKIE = 'cockpit'`.
  - `gate(req, { token, self }): Verdict`, where `req` is `{ method: string, url: string, cookie?: string, origin?: string }` (the raw headers) and `self` is `'http://127.0.0.1:<port>'`.
  - `Verdict = { status: 200 } | { status: 302, location: string, setCookie: string } | { status: 401 | 403, error: string }`.

- [ ] **Step 1: Write failing tests** in `test/web-auth.test.mjs`:
  - `newToken()` matches `/^[0-9a-f]{64}$/` and two calls differ.
  - `GET /?t=<token>` with no cookie → `{ status: 302, location: '/', setCookie: 'cockpit=<token>; HttpOnly; SameSite=Strict; Path=/' }`.
  - `GET /history?t=<token>&x=1` → location `/history?x=1` (only `t` is dropped).
  - `GET /?t=wrong` → 401. `GET /api/events` with no cookie → 401, with `error` matching `/open the link the terminal printed/`.
  - `GET /api/events` with cookie `cockpit=<token>` → 200. With `a=1; cockpit=<token>; b=2` → 200.
  - Review Focus 5: cookie `cockpit=<wrong>`, `cockpit`, `cockpit=`, `xcockpit=<token>`, and a token one character short → 401, never throws.
  - `POST /api/runs/1/stop` with the right cookie and `origin: self` → 200. With no origin → 403. With `http://localhost:<port>` → 403. With `http://evil.example` → 403.
  - A write with no cookie → 401 (the token is checked before the origin).
- [ ] **Step 2: Run** `node --test test/web-auth.test.mjs`. Expected: FAIL, cannot find `lib/web-auth.mjs`.
- [ ] **Step 3: Implement** `newToken` and `gate`. Compare tokens with `crypto.timingSafeEqual` on equal-length buffers. A different length means "no match" without calling it. Parse the URL with `new URL(url, self)`. Add JSDoc on each export.
- [ ] **Step 4: Run** `node --test test/web-auth.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Decide who may use the cockpit page"`

### Task 3: State from log lines (`lib/cockpit.mjs`, pure)

**Files:**
- Create: `lib/cockpit-types.mjs` (typedefs only, `export {}`)
- Create: `lib/cockpit.mjs`
- Test: `test/cockpit.test.mjs`

**Interfaces:**
- Produces, in `lib/cockpit-types.mjs`:
  - `@typedef {{ issue: number, stage: string, title: string | null, status: 'running' | 'done' | 'parked' | 'failed', startedAt: number, session: string | null, step: string | null, lastStepAt: number | null, endedAt: number | null, end: string | null, costUsd: number, tokensIn: number, cachedIn: number, tokensOut: number, denials: number, sessions: number }} Run`
  - `@typedef {{ repo: string, phase: 'starting' | 'running' | 'stopping' | 'stopped', warnings: string[], poll: string | null, runs: Run[] }} CockpitState`
- Produces, in `lib/cockpit.mjs`: `cockpit({ repo }): { feed(msg: string, at: number): boolean, state(): CockpitState }`. `feed` returns whether the state changed.

The line shapes come from `lib/look.mjs` RULES and `lib/run.mjs`. Match on the first line only, as `look` does.

- [ ] **Step 1: Write failing tests** in `test/cockpit.test.mjs`, one per line shape, with the exact strings:
  - Fresh state → `{ repo, phase: 'starting', warnings: [], poll: null, runs: [] }`.
  - `factory started for o/r (…) at abc — polling every 2 min, up to 2 at a time` → phase `running`. `stopping` → `stopping`. `stopped` → `stopped`.
  - `warning: base branch lacks x` → `warnings: ['base branch lacks x']`.
  - `#12 implement started (Fix the thing)` at 1000 → one run `{ issue: 12, stage: 'implement', title: 'Fix the thing', status: 'running', startedAt: 1000, session: null, step: null, lastStepAt: null, endedAt: null, end: null }`. `#13 review started on PR #40` → `title: null`, stage `review`.
  - `#12 implement session started` → `session: 'implement'`. `#12 gate step: Read lib/a.mjs` at 2000 → `step: 'Read lib/a.mjs', lastStepAt: 2000, session: 'gate'`. `#12 factory step: running checks` → `step: 'running checks'`, session unchanged.
  - `#12 implement done: https://…/pull/41` at 5000 → `status: 'done', endedAt: 5000, end: 'https://…/pull/41'`. `#12 parked: tests fail` and `#12 implement parked: tests fail` → `parked`, `end: 'tests fail'`. `#12 implement failed: boom` → `failed`.
  - A new `started` for an issue whose run has ended replaces that run. At most 20 ended runs are kept, the oldest dropped first. Running runs are never dropped.
  - A line for an issue with no run (`#99 gate step: x`) is ignored and `feed` returns `false`. A line that matches nothing returns `false`.
  - A poll line (whatever `pollLine` in `lib/loop.mjs` returns; copy one real example from `test/loop.test.mjs`) → `poll` holds it.
  - A multi-line message is read by its first line only.
  - Usage from session-ended lines (format: `usageLine` in `lib/usage.mjs`), added up per run:
    - `#12 gate session ended · 3 turns · 41s · 12k in (80% cached) · 3.4k out · ≈ $0.42` → `sessions: 1, tokensIn: 12000, cachedIn: 9600, tokensOut: 3400, costUsd: 0.42, denials: 0`.
    - Then `#12 implement session ended · 20 turns · 9m12s · 1.3M in (95% cached) · 18k out · ≈ $3.10 · 2 denied` → `sessions: 2, tokensIn: 1312000, cachedIn: 1244600, tokensOut: 21400, costUsd: 3.52, denials: 2`.
    - Counts read as `k` = 1 000 and `M` = 1 000 000. The cached share is rounded to whole tokens.
    - A bare `#12 implement session ended` (no usage) → `sessions` +1, nothing else changes.
    - A local run's `… · local, no token counts · local` → `sessions` +1 and no numbers.
    - A new run starts at all zeros.
- [ ] **Step 2: Run** `node --test test/cockpit.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `cockpit({ repo })` with a `Map` of runs, keyed by issue. `state()` returns a fresh object, running runs first and then the ended ones, newest first. The usage parser is a private function in `lib/cockpit.mjs`. It does not change `lib/usage.mjs`, whose line it reads. Add JSDoc on the export.
- [ ] **Step 4: Run** `node --test test/cockpit.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Build the cockpit state from log lines"`

### Task 4: The server (`lib/web.mjs`)

**Files:**
- Create: `lib/web.mjs`
- Test: `test/web.test.mjs`

**Interfaces:**
- Consumes: `gate`, `newToken` (Task 2). `CockpitState` (Task 3).
- Produces: `startWeb({ port, state, dist, token }): Promise<{ url: string, link: string, changed(): void, close(): Promise<void> }>`.
  - `url` is `http://127.0.0.1:<actual port>`.
  - `link` is `url + '/?t=' + token`.
  - `state` is a `() => CockpitState`.
  - `dist` is the folder of built page files.
  - It rejects with `Error('cockpit could not start: port <n> is in use')` on `EADDRINUSE`.

Routes in this step:
- `GET /api/events` is SSE: `event: state\ndata: <json>\n\n` on connect. Then `changed()` pushes at most once per 250 ms, trailing, so the last change is always sent.
- `GET /` and `GET /<file>` serve from `dist`. If `dist/index.html` is missing, `GET /` serves a built-in bare page: an `EventSource('/api/events')` that shows `repo`, `phase`, `warnings` and one line per run, plus the note "the full page is not built: run `npm run build` in `web/`".
- Anything else gets `404 { error: 'not found' }`. Every request goes through `gate` first.

- [ ] **Step 1: Write failing tests** in `test/web.test.mjs`. Use real HTTP on `port: 0`, `dist` as a `tempDir()` from `test/fakes/tmp.mjs`, and `fetch` with `redirect: 'manual'`:
  - `GET link` → 302 with `set-cookie` holding the token. `GET /` with that cookie → 200 HTML.
  - `GET /` with no cookie → 401 JSON `{ error }`.
  - With `dist/index.html` written to `<p>built</p>` → `GET /` returns it. Without it → the bare page, which contains `EventSource`.
  - `GET /api/events` with the cookie: the first event is `state` with `JSON.parse(data)` deep-equal to `state()`. After the state is changed and `changed()` is called 5 times in a row, exactly one more `state` event arrives within 600 ms, and it holds the new state.
  - Review Focus 2: open the stream, abort it with an `AbortController`, call `changed()`, wait 400 ms. Nothing throws and the server still answers `GET /`.
  - Review Focus 3: `GET /../package.json`, `GET /%2e%2e/package.json` and `GET /..%2fpackage.json` with the cookie → 404 (use `node:http` `request` with a raw `path`, since `fetch` normalises dots).
  - Review Focus 1: start one server and then a second on the first one's port → rejects with `/cockpit could not start: port \d+ is in use/`.
  - `close()` ends open streams and frees the port.
- [ ] **Step 2: Run** `node --test test/web.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `startWeb`.** Use `http.createServer` and `listen(port, '127.0.0.1')`. Serve static files only when `resolve(dist, '.' + decodedPath)` stays inside `dist`. Set the content type from the extension (`.html`, `.js`, `.css`, `.svg`, `.json`, `.woff2`). Answer JSON errors with `content-type: application/json`. Keep SSE clients in a `Set` and remove each one on `close`. Add JSDoc on the export.
- [ ] **Step 4: Run** `node --test test/web.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Serve the cockpit page and its live state"`

### Task 5: Start it with the factory

**Files:**
- Modify: `lib/settings.mjs:13` (`DEFAULTS`) and the `Config` typedef (`webPort?: number | null`)
- Modify: `factory.mjs` (near `const log = …` and after `factory started`)
- Modify: `docs/settings.md` (table row after `maxParallelChecks`)
- Test: `test/settings.test.mjs`, `test/behavior/web.test.mjs`

**Interfaces:**
- Consumes: `cockpit` (Task 3), `startWeb` and its `{ link, changed, close }` (Task 4), `newToken` (Task 2).

- [ ] **Step 1: Write failing tests.**
  - `test/settings.test.mjs`: the loaded settings have `webPort: null` when nothing sets it.
  - `test/behavior/web.test.mjs`, using `world({ settings: { webPort: 0 } })` with one issue scripted as in `test/behavior/screen.test.mjs`:
    - the output has a line matching `/cockpit: (http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]{64})/`;
    - `GET` on that link → 302 and a cookie;
    - with the cookie, `/api/events` sends a `state` whose `runs` has the issue with stage `implement`, and later `status: 'done'`;
    - Review Focus 4: no `state` event and nothing in `runs/` holds the token (search the run folder recursively);
    - a world without `webPort` prints no `cockpit:` line;
    - Review Focus 1: a server already listening on a port, and `world({ settings: { webPort: thatPort } })` → the output has `warning: cockpit could not start` and the issue still reaches `agent:done`.
- [ ] **Step 2: Run** `node --test test/settings.test.mjs test/behavior/web.test.mjs`. Expected: FAIL (no `webPort`, no `cockpit:` line).
- [ ] **Step 3: Wire it in.**
  - `DEFAULTS = { maxParallelChecks: 1, webPort: null }`.
  - In `factory.mjs`, before `log`, make `const view = cockpit({ repo: cfg.repo })` and `let web = null;` (log runs before the server starts). In `log`, call `if (view.feed(msg, Date.now())) web?.changed();` before `show`.
  - After the `factory started` log, if `cfg.webPort !== null`, call `startWeb({ port: cfg.webPort, state: view.state, dist: join(factoryRoot, 'web', 'dist'), token: newToken() })`. Print `cockpit: <link>` with `out.print` (shown in the terminal, never through `log`, so it never reaches the state).
  - On rejection, `log('warning: ' + e.message)` and go on without the page.
  - `await web?.close()` next to `release()` in `finally`.
- [ ] **Step 4: Add the row to `docs/settings.md`:** `` | `webPort` | null | the port of the cockpit page on 127.0.0.1; null = no page, 0 = any free port. The terminal prints the link to open. Its default is in `lib/settings.mjs` | ``
- [ ] **Step 5: Run** `npm test && npm run lint && npm run typecheck`. Expected: all pass, coverage floor held.
- [ ] **Step 6: Commit** `git commit -m "Start the cockpit page with the factory when webPort is set"`
