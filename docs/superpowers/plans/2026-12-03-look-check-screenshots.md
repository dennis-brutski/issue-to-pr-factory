# Look Check Screenshots Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run shots` saves 16 screenshots of the page and the prototype, and the review compares them for a change in `web/`.

**Architecture:** A Node script in `web/scripts/` serves the built page with a fake live stream and drives Playwright's Chromium (already in `~/.cache/ms-playwright`). The review reads the look check from `AGENTS.md`; `prompts/review.md` gets one target-neutral sentence.

**Tech Stack:** Node 26 (type stripping), Playwright 1.61.1, Vite, Vue 3.

**Spec:** `docs/superpowers/specs/2026-12-03-look-check-screenshots-design.md`

## Global Constraints

- `playwright` pinned to exactly `1.61.1` (the Chromium build on disk). No other new package.
- No `.mjs` in `web/`; the script is `.ts` with only erasable type syntax (Node runs it directly).
- No network: the page loads its fonts from `@fontsource`; the prototype is a local file.
- Chromium gets `--no-sandbox` only when `PW_CHROMIUM_NO_SANDBOX` is set.
- Owner's by-hand change: protected files (`web/package.json`, `web/package-lock.json`, `web/tsconfig.json`, `prompts/review.md`, `AGENTS.md`) may change. Commits: short imperative subject, no trailers.

## Review Focus

- A port already taken: the server listens on port 0, so two reviews at once do not clash.
- The page never connects (a build error, a wrong path): the script fails with a plain message instead of saving 16 blank shots. Step 2.3 waits for the page's root to have content.
- Chromium missing (Playwright bumped, browser not installed): Playwright's own error names the install command; the script adds nothing.
- The prototype's timers and random data: shots of it differ run to run; the review compares look, not data.
- `web/shots/` must never be committed: `.gitignore`.

---

### Task 1: `npm run shots`

**Files:**
- Modify: `web/package.json`, `web/package-lock.json` (via `npm install -E -D playwright@1.61.1`), `web/tsconfig.json` (`include` adds `"scripts/**/*.ts"`), `.gitignore` (`web/shots/`), `web/eslint.config.js` (ignores `shots/**`)
- Create: `web/scripts/shots-state.ts`, `web/scripts/shots.ts`

**Interfaces:**
- `shots-state.ts` exports `const state: CockpitState` (type from `../src/types`): repo `dennis-brutski/score-pad`, phase `running`, one warning, two running runs (one with steps across two rounds: checks failed, then fix), one ended run (`done`), with activity lines using the `📖 ⚙ ✏ 🧠` signs.
- `shots.ts`: no exports. Serves `dist/` (any unknown path → `index.html`) and `GET /api/events` as SSE (`event: state`, `data: <JSON>`), listens on port 0; for each size and theme, a new context with `viewport` and `colorScheme`, `goto('/')`, waits for `#app` to have children and `networkidle`, then `screenshot({ path: 'shots/page-<w>-<theme>.png' })`; same for `file://…/docs/prototype/cockpit.html` → `shots/prototype-<w>-<theme>.png`. Closes browser and server in `finally`. Prints one line: `16 screenshots in web/shots/`.

- [ ] **Step 1:** install Playwright, add the script line `"shots": "vite build && node scripts/shots.ts"`, tsconfig include, ignores.
- [ ] **Step 2:** write `shots-state.ts` and `shots.ts`.
- [ ] **Step 3:** run `npm run shots`. Expected: 16 PNGs, each larger than a blank page; open two (page 1440 dark, prototype 1440 dark) and look at them.
- [ ] **Step 4:** run it inside the agents' sandbox: a real factory session, or `bwrap` as `lib/confine.mjs` builds it, with `PW_CHROMIUM_NO_SANDBOX=1`, no network, `~/.cache/ms-playwright` read-only. Expected: the same 16 PNGs.
- [ ] **Step 5:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` in `web/`; `npm test`, `npm run lint`, `npm run typecheck` at the root. All pass.
- [ ] **Step 6:** commit "Save the cockpit page and the prototype as screenshots".

### Task 2: the review runs the look check

**Files:**
- Modify: `prompts/review.md` (after "Check, in this order: …"), `AGENTS.md` (new section `## Look check`)
- Local, not in git: `targets/issue-to-pr-factory.mjs` (`env.PW_CHROMIUM_NO_SANDBOX: '1'`, `sandboxRead: ['~/.cache/ms-playwright']`)

- [ ] **Step 1:** `prompts/review.md`: "When `AGENTS.md` has a look check for files this diff changes, run it, read the screenshots it names and report each difference it asks about as a finding."
- [ ] **Step 2:** `AGENTS.md` `## Look check`: for a diff that changes `web/`, run `npm --prefix web run shots`; read each `web/shots/page-<w>-<theme>.png` with `web/shots/prototype-<w>-<theme>.png`; report differences in spacing, colour, type, and text cut off or overflowing, naming the size, theme and the part; parts the page has not built yet are not a finding.
- [ ] **Step 3:** update the target file. Check a test exists that the prompt still renders (`npm test`).
- [ ] **Step 4:** live check, by hand with real Claude: a throwaway branch where one token colour is wrong; run a review session on it (or a `claude -p` with the rendered review prompt in the worktree). Expected: a finding naming that colour. Delete the branch.
- [ ] **Step 5:** all checks pass; commit "Have the review compare the cockpit page with the prototype".
