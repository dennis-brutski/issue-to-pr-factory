# Cockpit page in Vue — Implementation Plan

> **For agentic workers:** each task below is one factory issue; its section is the issue text. Task 0 is done by hand (it needs network). Steps follow the repo's rules (AGENTS.md): test first, plain wording, small changes. In `web/` the same rules hold, with Vitest instead of `node --test`.

**Goal:** The cockpit page in `web/`, in Vue, looking like Claude Design's prototype: the base and the Live screen on the live state, then each other screen once its API is merged.

**Architecture:** Vue 3 single-file components with `<script setup lang="ts">` and scoped styles; design tokens global. One Pinia store holds the live state from `/api/events`; `web/src/api.ts` is the only place that calls `fetch` or `EventSource`. Pure logic (formats, rounds) lives in `web/src/model/` with unit tests. The server side gains each run's steps and activity in `lib/cockpit.mjs`.

**Tech Stack:** Vue 3, Vite, TypeScript, `vue-tsc`, Pinia, `vue-router`, Vitest, `@vue/test-utils`, `happy-dom`, ESLint (`eslint-plugin-vue`, `typescript-eslint`), `@fontsource/inter`, `@fontsource/jetbrains-mono`, `uqr` (QR codes, for Settings). All pinned in `web/package-lock.json`.

**Spec:** `docs/superpowers/specs/2026-12-03-cockpit-vue-page-design.md`. **The look:** `docs/prototype/cockpit.html` (Claude Design's prototype, demo data). Every component names the prototype function it comes from.

## Order and why

```
Task 0 (web/ by hand) → 2 base → 3 data ──┬→ 4 shell → 5 live desk → 6 wide + phone ─┬→ 7 stop      (+ #405)
Task 12 (formats) ────────────────────────┘                ↑                        ├→ 8 inbox     (+ #408, which follows #406, #407)
Task 1 (live state) → Task 13 (rounds) ────────────────────┤                        ├→ 9 history   (+ #409)
Task 15 (screenshots, by hand) ────────────────────────────┘                        ├→ 10 stats    (+ #410, next to #409)
Task 14 (held-out tests, by hand) → Tasks 12 and 13                                 └→ 11 settings (+ #411)
```

- Tasks 2–6 each build on the last one's files (`App.vue`, `router.ts`, the store), so they run one after another.
- Tasks 12 and 13 are pure TypeScript with tests, in files nothing else touches, so they run next to that chain. They wait for the held-out tests (Task 14), so those exist before the code they check.
- Task 5 waits for the screenshot check (Task 15): from the pipeline on, the look matters most, and agents cannot see the page.
- Tasks 7–11 each need their API and the finished Live screen. They only add their own view and one route each, so they may run side by side; a conflict in `router.ts` is one line.
- Task 1 is server-only and can run at once.
- The stats API (#410) waits only for #405, not for history (#409): three API tracks instead of two.

Issues: Task 0 #415, Task 1 #416, Task 2 #417, Task 3 #418, Task 4 #419, Task 5 #420, Task 6 #421, Task 7 #422, Task 8 #423, Task 9 #424, Task 10 #425, Task 11 #426, Task 12 #433, Task 13 #434, Task 14 #431, Task 15 #432.

## Global constraints (every task)

- `lib/` and `factory.mjs` import only Node's standard library. Nothing outside `web/` imports from `web/`.
- No new package in `web/package.json`: agents have no network. A task that needs one stops and says which and why.
- `web/` code is TypeScript (`.ts`, `.vue` with `<script setup lang="ts">`). No `.mjs` files in `web/` (Biome lints those).
- Styles: tokens and base rules live only in `web/src/styles/`. Every other rule is in its component's `<style scoped>`, copied from the prototype's rule for that part. Colours only through the tokens (`var(--run)`, …), never a hex value in a component.
- No `v-html`. No markup built in strings.
- Nothing loads from the internet. Fonts come from `@fontsource`; icons are inline SVG in `AppIcon`.
- The page stores only the theme (`localStorage` key `cockpit-theme`). Never the token.
- Each component starts with one comment line naming its prototype function, e.g. `<!-- prototype: pipelineH, nodeH -->`.
- UI text is the prototype's text. Plain words, as in AGENTS.md rule 6.
- Checks that must pass: in the repo root `npm test`, `npm run lint`, `npm run typecheck`; in `web/` `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Agents cannot see the page. The owner compares it with the prototype on the pull request at 390, 1440, 2560 and 3840 wide, light and dark.

## Review focus

1. **The factory restarts.** It has a new token, so the stream answers `401`. The page shows the not-logged-in page, not an endless offline banner. (Test in Task 3.)
2. **Long text.** A 120-character title, a long command as the step, a long branch name: they cut with an ellipsis and never widen the page, on a phone too. (Tests in Tasks 5 and 6: the title and the step get the ellipsis class.)
3. **Nothing running.** No runs, or only ended ones: Live shows the prototype's empty state ("Nothing to do." with the label hint), not an empty frame. (Tests in Tasks 5 and 6.)
4. **Many runs and a long run.** Ten running runs, a run with 40 steps and 4 rounds: old rounds fold, the activity list keeps its height and scrolls. (Test in Task 5: four rounds → the first three fold, the last stays open.)
5. **A step with no time yet.** A run that just started has no steps, a step with no `lastStepAt`: no `NaN`, no negative time, the pipeline shows only the steps still to come. (Tests in Tasks 3 and 5.)

---

## Task 0 (by hand): Set up `web/`

Done in a session with network, not by the factory. Closed by its pull request.

- `web/package.json` (`"private": true`, `"type": "module"`), scripts:
  - `dev`: `vite`;
  - `build`: `vite build`;
  - `test`: `vitest run`;
  - `lint`: `eslint --max-warnings 0 .`;
  - `typecheck`: `vue-tsc --noEmit`.
- The packages of the tech stack, exact versions, `web/package-lock.json` committed.
- `web/vite.config.ts`:
  - the Vue plugin;
  - `server.proxy['/api']` to `http://127.0.0.1:${process.env.COCKPIT_PORT ?? 7777}`;
  - `test.environment: 'happy-dom'`.
- `web/tsconfig.json`:
  - strict;
  - `allowJs` for `../lib/cockpit-types.mjs`;
  - the path alias `@/` → `src/`.
- `web/eslint.config.js`: the `flat/recommended` presets of `eslint-plugin-vue` and `typescript-eslint`; ignores `dist`.
- `web/index.html`, `web/src/main.ts`, `web/src/App.vue`: an app that says "Cockpit", plus one Vitest test that mounts it.
- `web/src/types.ts`: re-exports `CockpitState` and `Run` from `../../lib/cockpit-types.mjs`. This checks that the import works.
- `.gitignore`: `web/dist/`.
- **The owner's changes, prepared:**
  - a `web` job in `.github/workflows/ci.yml`: `npm ci`, lint, typecheck, test and build in `web/`;
  - in `targets/issue-to-pr-factory.mjs`: setup runs `npm ci` in `web/`, and checks run the four `web/` checks.
- All four checks pass in `web/`. The root checks still pass.

---

## Task 1: Keep each run's steps and activity in the cockpit state

### Problem

The cockpit's live state knows only a run's current step. The page draws the whole run: every session and factory step with its time, in rounds, and a list of what the agent did. Today that is lost after each line.

### What to build

- **`lib/cockpit.mjs`:** each run gains:
  - **`steps: { name: string, kind: 'agent' | 'factory', at: number, failed: boolean }[]`:**
    - `#<n> <session> session started` adds `{ name: <session>, kind: 'agent' }`;
    - `#<n> factory step: <text>` adds `{ name: <text>, kind: 'factory' }`;
    - `#<n> checks failed, starting a fix session` sets `failed: true` on the last step, and changes nothing when there is none.
  - **`activity: { session: string, text: string, at: number }[]`:** every step line (`#<n> <session> step: <text>`, the factory's too), the newest 50.
  - `state()` copies `steps` and `activity` and their entries, so a caller cannot change the state.
- **`lib/cockpit-types.mjs`:** the two fields on `Run`, plus typedefs `RunStep` and `Activity`.
- Lines for a run that is not running still change nothing, as today.

### Tests that change

- `test/cockpit.test.mjs`: `a started line with a title opens a running run at all zeros` compares a whole run, so it gains `steps: [], activity: []`.

### Acceptance criteria

- `test/cockpit.test.mjs`, new `describe('steps and activity')`:
  - gate session, `factory step: setup`, implement session, `factory step: brakes` → four steps in that order, kinds agent, factory, agent, factory, their `at`, and `failed: false`;
  - `factory step: checks` then `checks failed, starting a fix session` → that step has `failed: true`, and `feed` returns true;
  - the failed line with no step → `feed` returns false;
  - 52 agent step lines then `factory step: brakes` → 50 entries; the first is the fourth line's; the last is `{ session: 'factory', text: 'brakes', at }`;
  - changing `state().runs[0].steps[0].name` or pushing to `activity` leaves the next `state()` unchanged.
- `npm test`, `npm run lint`, `npm run typecheck` pass.

---

## Task 2: The cockpit's look: tokens, fonts, base components, icons

### Depends on

- #415

### Problem

The Vue page in `web/` is empty. Every screen shares the design's tokens (colours for both themes, type scale, radii, motion), its fonts and a few small parts (card, button, chip, pill, status dot, issue number, icons).

### What to build

- **`web/src/styles/tokens.css`:** the prototype's `:root`, `@media (prefers-color-scheme: light)` and `:root[data-theme=light]` blocks, as they are (lines 9–12), and the `html` font size (line 13). Add `:root[data-theme=dark]` with the dark values, so a forced dark wins over a light system.
- **`web/src/styles/base.css`:** from the prototype:
  - body, box-sizing, `:focus-visible`, `button` and `a` resets;
  - `.mono`, `.lbl`, `.dim`, `.faint`, `.sr`;
  - the keyframes `pulse`, `glow`, `flow`, `flowv`, `slidein` and `flash`;
  - the `prefers-reduced-motion` rule.
- **`web/src/main.ts`:** imports `@fontsource/inter` (400, 500, 600, 700), `@fontsource/jetbrains-mono` (400, 500, 600) and both style files.
- **`web/src/components/base/`**, each with its prototype CSS scoped:

| Component | Props | Prototype |
|---|---|---|
| `AppIcon` | `name: IconName` | `I`, `ic`: every path of `I` as a typed map. Class `ico`, `aria-hidden`. |
| `BaseCard` | `as?: string` (default `section`) | `.card` |
| `BaseButton` | `variant?: 'default' \| 'primary' \| 'stop' \| 'danger' \| 'ghost'`, `size?: 'md' \| 'sm' \| 'icon'` | `.btn*` |
| `BaseChip` | `kind?: 'default' \| 'factory' \| 'running'` | `.chip`, `.chip-fac`, `.chip-run` |
| `BasePill` | `tone: 'run' \| 'done' \| 'wait' \| 'fail' \| 'draft' \| 'idle'` | `.pill`, `.p-*` |
| `StatusDot` | `tone?: 'run' \| 'done' \| 'wait' \| 'fail' \| 'idle'`, `live?: boolean` | `.dot`, `.live` |
| `IssueTag` | `issue: number`, `big?: boolean` | `tagH`: colour `t${(issue % 6) + 1}` |

  Each component has a slot for its content.
- **`App.vue`:** a temporary page that shows each base component once in both states, until Task 4 replaces it.

### Acceptance criteria

- `web/src/components/base/IssueTag.test.ts`: issue 412 renders `#412` with class `t5`; issue 6 has class `t1`.
- `web/src/components/base/AppIcon.test.ts`: `name="check"` renders an `svg` with `aria-hidden="true"` and the check path.
- `web/src/components/base/BaseButton.test.ts`: `variant="primary" size="sm"` has both classes; `disabled` passes through.
- No hex colour outside `tokens.css` (`grep -rnE '#[0-9a-fA-F]{3,8}\b' web/src --include=*.vue` finds only `AppIcon` paths, if any).
- The `web/` checks and the root checks pass.

---

## Task 3: Live data: the store, the stream, the clock, the theme

### Depends on

- #417

### Problem

The page needs the factory's live state from `/api/events`, to know when the factory is gone (offline) or the login is no longer valid (factory restarted with a new token), one clock for all running times, the theme switch, and the frame for phone, desk and wide screens.

### What to build

- **`web/src/api.ts`**, the only file that calls `fetch` or `EventSource`:
  - `connect(on: { state(s: CockpitState): void; lost(): void; loggedOut(): void }): () => void`;
  - it opens `EventSource('/api/events')` and passes each `state` event's parsed data on;
  - on an error, it calls `lost()`, then asks `fetch('/api/events')` once and reads only the status: `401` → `loggedOut()` and close the source. It aborts that fetch's body;
  - the returned function closes everything.
- **`web/src/stores/cockpit.ts`**, Pinia `useCockpitStore`:
  - state `state: CockpitState | null`, `connection: 'connecting' | 'live' | 'offline' | 'loggedOut'`, `frozenAt: number | null`;
  - actions `receive(s)` (live, `frozenAt` null), `lost()` (offline, `frozenAt = Date.now()` the first time only), `loggedOut()`;
  - getters `running` (runs with status `running`) and `ended` (the others).
- **`web/src/composables/`:**
  - `useNow(): Readonly<Ref<number>>`: one shared clock, ticking every second while any component uses it, frozen at `frozenAt` while offline;
  - `useTheme(): { theme: Ref<'system' | 'light' | 'dark'>, setTheme(t): void }`: reads and writes `localStorage` `cockpit-theme`, sets or removes `data-theme` on `<html>`, ignores a stored value that is none of the three;
  - `useLayout(): Readonly<Ref<'phone' | 'desk' | 'wide'>>`: `< 640px` phone, `>= 2000px` wide (`matchMedia`).
- Time and number formats come from `web/src/model/format.ts` (Task 12, #433).
- **`web/src/views/LoggedOut.vue`** (prototype `c401H`): the desktop text, and the phone text when the layout is phone. The terminal example line shows the page's own origin with `/?t=…`.
- **`App.vue`:** connects on mount and closes on unmount, shows `LoggedOut` when logged out, and adds the class `is-off` (prototype `.is-off`) to the frame while offline.

### Acceptance criteria

- `web/src/api.test.ts`, with a fake `EventSource` and `fetch`:
  - a `state` event reaches `state()` parsed;
  - an error with fetch status 200 → only `lost()`;
  - an error with fetch status 401 → `lost()` then `loggedOut()`, and the source is closed;
  - the returned function closes the source.
- `web/src/stores/cockpit.test.ts`:
  - `lost()` twice keeps the first `frozenAt`;
  - `receive` after `lost` → live again, `frozenAt` null;
  - `running` and `ended` split the runs.
- `web/src/composables/useTheme.test.ts`:
  - `setTheme('dark')` sets `data-theme="dark"` and stores it;
  - `setTheme('system')` removes the attribute;
  - a stored `"blue"` reads as `system`.
- `web/src/App.test.ts`: with the store logged out, the page shows "Open the link the factory printed in the terminal."
- The `web/` checks and the root checks pass.

---

## Task 4: The shell: status bar, rail, navigation, phone tabs

### Depends on

- #418
- #433

### Problem

Every screen sits in the same frame: a status bar with the factory's state and the theme switch, banners, and on a desk a rail with the runs and the page links, on a phone a top line and tabs at the bottom.

### What to build

- **`web/src/router.ts`:**
  - hash history; routes `/live` (default, redirect from `/`) and `/run/:issue`;
  - each route's `meta` has `nav?: { label: string, icon: IconName }`;
  - `NavLinks` and `PhoneTabs` list the routes that have `meta.nav`, so a later screen adds one route only.
- **`web/src/components/shell/`:**

| Component | Prototype | Notes |
|---|---|---|
| `StatusBar` | `statusBarH` | Repo with the factory icon, "running · N", the `poll` line as it is, the warnings button, the home-network link (to `#/settings`, only once that route exists), `ThemeSwitch`. `phase` `stopping` or `stopped` → the halted look (`.sb.halted`), with "factory stopping" or "factory stopped". |
| `ThemeSwitch` | `themeBtn`, `.seg` | System, Light, Dark; `aria-pressed`. |
| `WarningsPopover` | the warnings dialog | Opens from the status bar button. Closes on Escape and on Close. Hidden when there are no warnings. |
| `AppBanner` | `bannersH` | Offline: "Factory offline — reconnecting…" and "Numbers below are from HH:MM:SS and are not live." |
| `RunRail` | `railH` | Running (dot, issue, title, stage · step, started ago); Finished, the three newest ended (dot by status: done green, parked amber, failed red; `stage · end`). Queued is left out until the state has a queue. |
| `NavLinks` | the `.nav` part of `railH` | |
| `PhoneTabs` | `tabsH` | |

- **`App.vue`:**
  - desk and wide: status bar, banner, `.body` with rail and `<main>`;
  - phone: the top line (`render`'s phone header: repo, and a halted or offline pill), the scroll area and tabs;
  - `<RouterView>` in `<main>`. The wide layout leaves out the rail's Running section (prototype `railH(wide)`).

### Acceptance criteria

- `web/src/components/shell/StatusBar.test.ts`:
  - two running runs → "running · 2";
  - the poll line text shows;
  - `phase: 'stopped'` → class `halted`;
  - one warning → the button says "1 warning", two → "2 warnings", none → no button.
- `web/src/components/shell/RunRail.test.ts`:
  - running runs listed oldest first, ended ones newest first, at most three;
  - a 120-character title has the ellipsis class `rr-title`;
  - a parked run's dot has tone `wait`.
- `web/src/components/shell/NavLinks.test.ts`: only routes with `meta.nav` are listed, and the current route has `aria-current="page"`.
- `web/src/components/shell/WarningsPopover.test.ts`: Escape closes it.
- The `web/` checks and the root checks pass.

---

## Task 5: Live on a desk: the run, its pipeline in rounds, now, activity, usage

### Depends on

- #419
- #434
- #432

### Problem

The Live screen's hero is the selected run's progress: every session and factory step in rounds (Claude Design's direction A, "a track with stacked rounds"), what runs now and for how long, what the agent just did, and what the run costs.

### What to build

- `rounds` and `toolOf` come from `web/src/model/rounds.ts` and `web/src/model/activity.ts` (Task 13, #434).
- **`web/src/components/live/`:**

| Component | Prototype | Notes |
|---|---|---|
| `RunPipeline` | `pipelineH` | Props `run`, `compact?`. Rounds as rows; at most 8 steps per row (6 compact), the rest on a "continued" row. With more than two rounds every old round folds to a `RoundFold` line, and its button unfolds it. The legend. |
| `PipelineNode` | `nodeH` | Circle for agent, square for factory; done ✓, failed ✗, running live dot and glow, next dashed; name, time, `sr` text "agent session, running". |
| `RoundFold` | the fold button, `miniH` | |
| `NowReadout` | `readoutH` | Now pill, step name, kind chip, the run's `step` text as the command (factory steps with `$ `), the big time since `lastStepAt` (or since the step's `at` when null), "session <name>" for agent steps. Sub-checks (lint, type check, tests) are left out: the state does not have them. |
| `ActivityFeed` | `feedRowH`, `feedH`, `paintFeed` | Props `activity`, `limit?`. Session chip, tool icon (`toolOf`), argument; the last row of a running run is running with its live time. Sticks to the bottom unless hovered or focused. "No steps yet." when empty. |
| `UsageCard` | `usageH` | Cost, tokens in, cached % (`cachedIn / tokensIn`, 0 when no tokens), out, sessions, denied (warn box when > 0). A number that changed flashes (`.flash`). |

- **`web/src/views/LiveDesk.vue`** (`liveDeskH`), the `/live` view on a desk:
  - the selected run, or the first running one: header with `IssueTag`, title, stage chip, branch `factory/issue-<n>`, "Issue" link to `https://github.com/<repo>/issues/<n>`;
  - the pipeline card with Elapsed and "Since last step" (time only; the idle limit comes with Settings), then `NowReadout`;
  - `ActivityFeed` and `UsageCard` side by side.
  - Selecting a run in `RunRail` shows it: the selection is `?run=<n>` in the route.
  - No running run → `emptyLiveH`'s "Nothing to do." with the `agent:implement` hint.

### Acceptance criteria

- `web/src/components/live/RunPipeline.test.ts`:
  - four rounds → three `RoundFold`s and the last round open, as the prototype (`fold = n > 2 && !last`); clicking a fold opens it;
  - 12 steps in one round → a "continued" row;
  - a `next` step has the dashed class.
- `web/src/views/LiveDesk.test.ts`:
  - no running runs → "Nothing to do.";
  - a 120-character title and step have the ellipsis classes;
  - `?run=13` shows run 13.
- The `web/` checks and the root checks pass.

---

## Task 6: Live on a 4K screen and on a phone

### Depends on

- #420

### Problem

On a wide screen (2000 px and up) Live shows every running run side by side. On a phone it shows the factory's state in big numbers and the runs as cards, and one run opens as a vertical list of steps (Claude Design's direction C).

### What to build

- **`web/src/components/live/RunCard.vue`** (`runCardH`): a running run as a card:
  - header with tag, stage and title;
  - Elapsed and Since last step;
  - `RunPipeline` compact;
  - a Now box: step, kind, time and command;
  - one usage line;
  - `ActivityFeed` with `limit` 5.
- **`web/src/views/LiveWide.vue`** (`liveWideH`):
  - "Running" with "N running" (the slot count is left out until the state has it);
  - the cards in the `.runs` grid;
  - the empty state when nothing runs.
  - The "Waits for you" column and the 30-day stats are left out; Tasks 8 and 10 add them.
- **`web/src/views/LivePhone.vue`** (`livePhoneH`):
  - the state card: "All fine", or "Halted", or "Factory offline"; the running count (the inbox and queue counts are left out until their data exists); the poll line; the warnings link;
  - "Running" as `PhoneRunCard`s.
- **`web/src/components/live/PhoneRunCard.vue`**: a link to `#/run/<n>` with the `.ministrip` (one bar per step, from `rounds`).
- **`web/src/views/RunPhone.vue`** (`runPhoneH`), the `/run/:issue` route on a phone:
  - a back button, tag, stage and title;
  - Elapsed and Since last step;
  - old rounds as fold lines;
  - the current round as `VerticalSteps`, with the Now box under the running step;
  - the usage card;
  - the activity in a `<details>` with `limit` 12.
  - On a desk, `/run/:issue` shows `LiveDesk` with that run.
- **`web/src/components/live/VerticalSteps.vue`** (`.vl`, `.vr`, `vs`).
- `/live` picks `LivePhone`, `LiveDesk` or `LiveWide` by `useLayout`.

### Acceptance criteria

- `web/src/views/LiveWide.test.ts`: three running runs → three `RunCard`s; none → "Nothing to do.".
- `web/src/views/LivePhone.test.ts`:
  - two running runs → "2" over "running" and two cards linking to `#/run/<n>`;
  - `phase: 'stopped'` → "Halted";
  - offline → "Factory offline".
- `web/src/views/RunPhone.test.ts`:
  - a two-round run → one fold line and the second round's steps as rows, the running one with class `cur`;
  - an unknown issue → the empty state with a link back to Live.
- `web/src/components/live/PhoneRunCard.test.ts`: a 120-character title has the ellipsis style.
- The `web/` checks and the root checks pass.

---

## Task 7: Stop a run from the page

### Depends on

- #421
- #405

### Problem

The owner stops a run with `k` in the terminal. The page shows a Stop button that asks first, as Claude Design drew it.

### What to build

- **`web/src/api.ts`:**
  - `stopRun(issue: number): Promise<{ ok: true } | { ok: false; error: string }>`;
  - it sends `POST /api/runs/<n>/stop` with `content-type: application/json` and body `{}`;
  - a non-2xx answer gives its `error` text;
  - a network failure gives "The factory did not answer.".
- **`web/src/components/live/StopButton.vue`** (`stopBtnH`):
  - the button;
  - the confirm popover "Stop #<n>?", "The run parks and keeps its work.", Keep running and Stop run;
  - Keep running has focus when it opens;
  - Escape or a click outside closes it;
  - while the request runs, Stop run is disabled.
  - An error shows in a toast.
- **`web/src/components/shell/AppToasts.vue`** and `useToasts()` (prototype `toast`, `.toasts`): messages that leave after 4.2 s.
- The button sits in `LiveDesk`'s header, in `RunCard` (small) and in `RunPhone`.

### Acceptance criteria

- `web/src/api.test.ts`, new cases:
  - `stopRun(12)` posts to `/api/runs/12/stop` with the JSON header;
  - a 409 `{ error: '#12 has no session running' }` → `{ ok: false, error: '#12 has no session running' }`;
  - a rejected fetch → "The factory did not answer.".
- `web/src/components/live/StopButton.test.ts`:
  - clicking Stop opens the dialog with focus on Keep running;
  - Escape closes it without a request;
  - Stop run calls `stopRun` once and is disabled until it answers;
  - an error shows as a toast.
- The `web/` checks and the root checks pass.

---

## Task 8: The inbox page

### Depends on

- #421
- #408

### Problem

What waits for the owner (stopped runs, issues ready to approve, setup approvals with the protected diff) is on GitHub and in the terminal. The page shows it as Claude Design drew it, with the actions.

### What to build

- **`web/src/api.ts`:** `inbox()` (`GET /api/inbox`) and the action calls of #407 and #408, each `Promise<{ ok: true; … } | { ok: false; error: string }>`, typed with `Inbox`, `Stopped`, `Ready`, `Setup` from `lib/cockpit-types.mjs`.
- **`web/src/stores/inbox.ts`**, Pinia:
  - loads on the inbox route and every time the live state changes, at most every 10 s;
  - after an action it loads again.
- **The route `/inbox`**, `meta.nav` "Inbox" with icon `inbox`. A count badge in `NavLinks` and `PhoneTabs` (`.badge`, `.tb`).
- **`web/src/views/InboxPage.vue`** (`inboxH`) and **`web/src/components/inbox/`**:
  - `InboxCard` (`inboxCardH`): the three kinds;
  - `AnswerForm` (the `.answer` part);
  - `ConfidenceBar` (`.conf`);
  - `SetupDiff` (`.diff`, `checkDiffRead`): a file counts as read once its diff is scrolled to the end; approve is disabled until every file is read.
  - Filters All, Stopped, Setup and Ready.
  - Both empty states.
- **Live:** the "Waits for you" column in `LiveWide` and the section in `LivePhone` (`liveWideH`, `livePhoneH`), the compact cards.

### Acceptance criteria

- Tests for: the filters; Post and retry with an empty answer refuses and marks the field `aria-invalid`; approve stays disabled until every file was scrolled to the end; a double click on Retry sends one request; a `409` shows its message as a toast and the inbox loads again.
- The `web/` checks and the root checks pass.

---

## Task 9: The history pages

### Depends on

- #421
- #409

### Problem

Past runs are only in the log folders. The page lists them and shows one run's timeline and where its time went, as Claude Design drew it (History, History · one run).

### What to build

- **`web/src/api.ts`:** `history()` and `historyRun(issue)`, typed from `lib/cockpit-types.mjs`.
- **The route `/history`**, `meta.nav` "History" with icon `history`.
  - **`HistoryPage.vue`** (`historyH`): search by number or title, stage and outcome filters, totals, the table, the empty state.
- **The route `/history/:issue`**, no nav.
  - **`HistoryRun.vue`** (`historyRunH`): the breadcrumb, the summary tiles, the timeline (`.tl`, `.tr`), "Who spent the time" as lanes (`.lanes`: Claude Design's direction B, width is time), the outcome card.
  - The "waited for you" tile and lane show only when the API gives that time.
- Ended runs in `RunRail` link to `#/history/<n>`.

### Acceptance criteria

- Tests for: the search finds `#409` and part of a title; the filters combine; a run's lanes have widths that add up to 100%; an unknown issue shows "Run not found." with a link back.
- The `web/` checks and the root checks pass.

---

## Task 10: The stats page

### Depends on

- #421
- #410

### Problem

The counts `npm run stats` prints are only in the terminal. The page shows them as Claude Design's Stats screen, and the 4K Live screen shows the last 30 days.

### What to build

- **`web/src/api.ts`:** `stats(days: 7 | 30 | 90)`.
- **The route `/stats`**, `meta.nav` "Stats" with icon `stats`.
  - **`StatsPage.vue`** (`statsH`): the period switch, tiles, and the charts as SVG or CSS bars, no chart library: pull requests by outcome, rework, why runs stop, time per issue, cost per day.
  - A chart has `role="img"` and an `aria-label` saying what it shows.
  - A chart whose data the API does not give is left out.
- **`LiveWide`** at 3200 px and up: "Last 30 days" with the tiles and two charts (`liveWideH`'s `big` branch).

### Acceptance criteria

- Tests for: switching the period loads that period; a day with no data draws an empty bar, not a gap; bar heights scale to the period's highest value.
- The `web/` checks and the root checks pass.

---

## Task 11: The settings page and access

### Depends on

- #421
- #411

### Problem

Settings are only in files. The page shows every setting, lets the owner change the operating ones, shows the trust ones read-only, and shows how to open the page on a phone (link, certificate fingerprint, QR code), as Claude Design drew it.

### What to build

- **`web/src/api.ts`:** `settings()`, `changeSetting(key, value)`, `resetSetting(key)` and `access()`, as #411 defines them.
- **The route `/settings`**, `meta.nav` "Settings" with icon `settings`. The status bar's "home network" link points here.
- **`SettingsPage.vue`** (`settingsH`, without the demo controls):
  - **Access:** the links with Copy, the fingerprint in groups of four, the warning note, the QR code.
    - The QR code is drawn with `uqr` from the home-network link with the token, which `access()` gives.
    - It hides after 60 s, when the window loses focus and when the page is hidden.
  - **Operating settings:** a row per setting, with:
    - its source chip;
    - "applies now" or "next session" / "next run", as the API says;
    - reset;
    - "file says …";
    - the server's error under the field (`aria-invalid`, `aria-describedby`).
    - It saves after 350 ms without typing, or on blur.
  - **Trust settings**, read-only, with "change in <file>".
- `NowReadout`'s "Since last step" gains "of NN:00 idle limit" and the gauge (`idleH`), from `sessionIdleMin`.

### Acceptance criteria

- Tests for:
  - the QR code hides after 60 s, on blur and when the page is hidden;
  - a server error on a setting shows under its field with `aria-invalid`;
  - reset calls `resetSetting`;
  - trust rows have no input;
  - the token never ends up in `localStorage`.
- The `web/` checks and the root checks pass.

---

## Task 12: The cockpit page's time and number formats

### Depends on

- #431

### What to build

- **`web/src/model/format.ts`**, ported from the prototype's `clockFmt`, `durFmt`, `tok`, `money` and `relFmt`. Each never shows `NaN` or a negative number; it treats those as 0:
  - `clock(seconds)`;
  - `duration(seconds)`;
  - `tokens(n)`;
  - `money(usd)`;
  - `ago(ms, now)`.

### Acceptance criteria

- `web/src/model/format.test.ts`:
  - `clock`: 42 → `0:42`, 3725 → `1:02:05`, -5 → `0:00`, NaN → `0:00`;
  - `duration`: 2 → `2s`, 362 → `6m02s`, 360 → `6m`, 1320 → `22m`, 4320 → `1h 12m`;
  - `tokens`: 812 → `812`, 1500 → `1.5k`, 195000 → `195k`, 1300000 → `1.3M`;
  - `money(3.52)` → `≈ $3.52`;
  - `ago`: 30 s → `now`, 5 min → `5m`, 3 h → `3h`, 2 days → `2d`.
- The `web/` checks and the root checks pass.

---

## Task 13: A run's steps in rounds, and the tool of an activity line

### Depends on

- #416
- #431

### What to build

- **`web/src/model/rounds.ts`:**
  - `type ShownStep = { name: string; kind: 'agent' | 'factory'; status: 'done' | 'failed' | 'running' | 'next'; startedAt: number | null; seconds: number | null }`;
  - `type Round = { steps: ShownStep[]; loop: string | null }`;
  - `rounds(run: Run, now: number): Round[]`.
  - A step's `seconds`:
    - the next step's `at` minus its own;
    - for the last step: `now` (running run) or `endedAt` (ended run), minus its own.
  - The last step of a running run is `running`; a `failed` step is `failed`; the others are `done`.
  - A new round starts:
    - after a failed step, with `loop` "checks failed → back to the agent";
    - when an agent session already in the current round starts again, with `loop` "another <name> round".
  - Steps still to come (`next`), only for a running run, after its last real step:
    - the stage's usual order: implement `gate, setup, implement, brakes, checks, push, pull request`; review `review, fix, brakes, checks, push`; merge `merge, brakes, checks, push`; explore `explore`;
    - start after the last place the last real step's name appears in that order;
    - a factory step's text counts by its first word, so "checks and held-out checks" counts as `checks`;
    - no match → no `next` steps;
    - a run with no steps → the whole order as `next`.
- **`web/src/model/activity.ts`:**
  - `toolOf(entry: Activity): { tool: 'Read' | 'Bash' | 'Edit' | 'thinking' | 'factory' | 'other'; arg: string }`;
  - the leading `📖`, `⚙`, `✏` or `🧠` decides the tool; session `factory` → `factory`.

### Acceptance criteria

- `web/src/model/rounds.test.ts`:
  - implement run with gate, setup, implement, brakes, checks at times 0, 70, 108, 1428, 1430, running, now 1472 → one round; checks running with 42 s; `next` push and pull request;
  - the same with checks failed, then fix and brakes → two rounds, the second with `loop` "checks failed → back to the agent", the first round's checks `failed` with 185 s;
  - a review run with review, fix, brakes, checks, push, review → two rounds, the second with `loop` "another review round";
  - "checks and held-out checks" running → `next` push and pull request;
  - an ended run → no `next` steps, and the last step's time ends at `endedAt`;
  - a running run with no steps → implement's whole order as `next`, all with `startedAt` null;
  - an unknown step name last → no `next` steps.
- `web/src/model/activity.test.ts`: `📖 src/a.ts` → Read `src/a.ts`; `⚙ npm test` → Bash; `✏ x` → Edit; `🧠 thinking` → thinking; a factory entry → factory.
- The `web/` checks and the root checks pass.

---

## Task 14 (by hand): Held-out tests for the cockpit page

Vitest tests for the page's logic, kept in `heldOutDir` outside the repo, run by `heldOutChecks`. What they check is not written down anywhere agents can read. Tests for parts not built yet are skipped until the part exists.

---

## Task 15 (by hand): Screenshots in the review

`npm run shots` in `web/` (Playwright, pinned) saves the page with a fixed test state and the prototype at 390 × 844, 1440 × 900, 2560 × 1440 and 3840 × 2160, light and dark. Setup installs Chromium for it; the review prompt (protected) has the review session compare each pair and report what differs. Details in #432.
