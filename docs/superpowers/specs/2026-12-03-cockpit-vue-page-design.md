# Cockpit page in Vue — design

Step 3 of the cockpit spec (`2026-12-02-web-cockpit-design.md`): the Vue app in `web/`, built from Claude Design's prototype (`docs/prototype/cockpit.html`).

## Why

The factory runs for hours, often overnight, and today shows its work only as terminal lines. The cockpit lets the owner watch runs live, and later look back at history and stats, steer runs and change settings, from a desktop, a 4K screen or a phone in the home network. The owner is learning Vue with this page, so the code should be the way Vue is meant to be written, a codebase to learn from, not a port of the prototype's string templates.

## Goals

- The page looks like the prototype: same tokens, both themes (System / Light / Dark), the same layouts at 390 × 844 (phone), 1440 × 900 (desk) and 2560 / 3840 wide.
- This project builds the base and the Live screen on real data from `/api/events`: status bar, run rail, the run's pipeline (direction A: a track with stacked rounds), the "Now" readout, activity, usage, the wide card grid, the phone list and the phone run view (direction C: vertical), the not-logged-in page and the offline banner.
- The base is ready for the factory to add the other screens (Inbox, History, one run's history, Stats, Settings) as issues, each once its API from #406–#411 is merged. An agent with no network and no browser can do that: the lockfile is committed, the checks run headless, and every component names the prototype function it comes from.
- Idiomatic Vue 3: Composition API with `<script setup lang="ts">`, single-file components with scoped styles, Pinia for shared state, `vue-router`, composables for shared behaviour, base components for the shared look.

## Non-goals

- Inbox, History, Stats and Settings screens. They are later factory issues (see Order).
- The prototype's demo controls, simulation and sample data.
- Any server API beyond what exists. The Stop button is wired only if #405 (`POST /api/runs/:issue/stop`) is merged when this is built; otherwise it is left out and step 8 files it as an issue.
- Queue, next-poll countdown, check slots, the idle limit and the issue-phase chips (explore · implement · review · merge). The live state does not carry them today. They come with the issues that add them to the state.

## Anti-goals (a failure even if it works)

- The page drifts from the design: other spacing, colours or type than the prototype.
- The page loads anything from the internet (fonts, icons, scripts). It must work with no internet.
- The token ends up anywhere the page can read: no `localStorage`, no URL kept after the login redirect. The `HttpOnly` cookie is the login.
- A later agent cannot work on `web/`: checks that need a browser, a network, or a step only a human can run.
- The prototype's string-HTML approach carried over (`v-html`, building markup in strings).

## Constraints

- **ADR 0006 (amended) and 0011:** `web/` has its own `package.json` and lockfile; `lib/` and `factory.mjs` import nothing from it. The factory serves `web/dist/` (`lib/web.mjs`, already built and merged) and shows a bare page when it is missing.
- **Protected files are the owner's:** CI (`.github/workflows/ci.yml`), the root `package.json`, `biome.json`, `tsconfig.json` and the target file. The plan prepares those changes; the owner makes them.
- **Agents have no network.** Packages are installed by setup, which has network (`npm ci`). So `web/package-lock.json` is committed and every dependency pinned to an exact version.
- **One contract:** the shapes live as JSDoc typedefs in `lib/cockpit-types.mjs`. The Vue app imports them as types (`allowJs`), so a field the server changes fails `vue-tsc` in `web/`.
- **Lint scopes do not overlap:** Biome lints `**/*.mjs`. Files in `web/` are `.ts` and `.vue` (including `vite.config.ts`), linted by ESLint in `web/`.
- **Tests:** the root `npm test` (coverage floor on `lib/**` and `*.mjs`) does not cover `web/`. `web/` has its own `npm test`.
- **Repo rules hold in `web/` too:** test first, small readable changes, plain wording in UI text and comments.

## Approaches

How to turn the prototype into Vue:

1. Keep the prototype's stylesheet as one global CSS file and split its markup into components. Closest to the design, least work, but not how Vue is usually written.
2. **Idiomatic Vue: tokens global, everything else scoped to its component. Chosen** (the owner: "use Vue best practices"). Every rule is touched once, so drift is the risk, and the visual check against the prototype (below) is how we catch it.
3. Wrap the prototype in Vue nearly as-is. Fastest, but nothing to learn from and nothing the factory can build on cleanly. Dropped.

Who builds what (the owner picked A): the base and Live by hand now; the factory builds each other screen as an issue once its API is merged. Building every screen now on sample data (B) does work twice; leaving it all to the factory (C) matches the look worse, since agents have no browser.

## Server side: what the live state gains

`lib/cockpit.mjs` (pure, test first in `test/cockpit.test.mjs`) keeps per run:

- `steps: { name, kind: 'agent' | 'factory', at, failed }[]`: a step per session start (`#n <session> session started`) and per factory step (`#n factory step: <text>`). `#n checks failed, starting a fix session` marks the last step failed.
- `activity: { session, text, at }[]`: every step line, agent tool steps (`📖 file`, `⚙ command`, `✏ file`) and factory steps, the newest 50.
- `state()` copies both arrays deep enough that callers cannot change the state.

The typedefs in `lib/cockpit-types.mjs` gain the two fields. The one existing test that compares a whole run (`a started line … opens a running run at all zeros`) gains `steps: [], activity: []`.

## The Vue app

### Stack (pinned, in `web/package.json`)

Vue 3, Vite, `@vitejs/plugin-vue`, TypeScript, `vue-tsc`, Pinia, `vue-router`, Vitest, `@vue/test-utils`, `happy-dom`, ESLint with `eslint-plugin-vue` and `typescript-eslint`, `@fontsource/inter`, `@fontsource/jetbrains-mono`. No UI kit, no chart library, no icon package: the prototype's icons are inline SVG paths, kept in one `AppIcon` component.

Scripts: `dev` (Vite, `/api` forwarded to the running factory at `127.0.0.1:<webPort>`, port from an env var, default 7777), `build`, `test`, `lint`, `typecheck`. In dev, open the factory's printed link once first: the cookie is per host, not per port, so the Vite page on `127.0.0.1` sends it too.

### Layout

```
web/
  index.html
  package.json, package-lock.json, vite.config.ts, tsconfig.json, eslint.config.js
  src/
    main.ts             app, Pinia, router, fonts, global styles
    App.vue             picks the frame: phone (< 640 px), desk, wide (≥ 2000 px)
    api.ts              the only place that calls fetch or EventSource
    router.ts           hash routes: /live, /run/:issue (later /inbox, /history, …)
    stores/cockpit.ts   the state, connection (connecting · live · offline · logged out), when it froze
    composables/        useNow (one shared 1 s clock), useTheme, useLayout
    model/              pure TypeScript, unit-tested: format (clock, durations, tokens, money, "5m"), rounds (steps → rounds), view helpers
    styles/             tokens.css (both themes, type scale, motion), base.css (reset, body, focus, reduced motion)
    components/base/    BaseButton, BaseCard, BaseChip, BasePill, StatusDot, IssueTag, AppIcon
    components/shell/   StatusBar, ThemeSwitch, WarningsPopover, AppBanner, RunRail, NavLinks, PhoneTabs
    components/live/    RunPipeline, PipelineNode, RoundFold, NowReadout, ActivityFeed, UsageCard, RunCard, PhoneRunCard, VerticalSteps
    views/              LiveDesk, LiveWide, LivePhone, RunPhone, LoggedOut
```

Each component starts with a one-line comment naming the prototype function it comes from (for example `// prototype: pipelineH, nodeH`), so a later agent can compare.

### Styles

- `tokens.css` is the prototype's `:root` blocks as they are: custom properties for both themes, `prefers-color-scheme` for System, `data-theme` on `<html>` to force one. Font size `clamp(15px, calc(.3vw + 11.5px), 22px)` on `html`, so the 4K layout scales by `rem`.
- `base.css`: box-sizing, body, `:focus-visible`, `.sr` (screen-reader text), keyframes, `prefers-reduced-motion`.
- Everything else lives in the component that draws it, in `<style scoped>`, copied from the prototype's rules for that part.

### Data flow

- `api.ts` opens `EventSource('/api/events')` and hands each `state` event to the store. On an error the store goes offline, keeps the last state and the time it froze, and the page dims it (the prototype's `.is-off`). `EventSource` reconnects by itself; the next `state` event makes it live again.
- Logged out: on an error, `api.ts` asks `GET /api/events` with `fetch` once and reads only the status. `401` → the not-logged-in page (desktop and phone texts from the prototype).
- Times on the page count from the server's timestamps with one shared clock (`useNow`). `shortcut: assumes the phone's clock is close to the server's; send the server time with each state if they drift.`
- Theme: `useTheme` keeps `system | light | dark` in `localStorage` (`cockpit-theme`) and sets `data-theme` on `<html>`. That is the only thing the page stores.

### Live screen from today's state

| Design piece | From |
|---|---|
| Status bar: repo, state, warnings, theme | `repo`, `phase`, `runs` (running count), `warnings` |
| Status bar: plan usage, usage-limit wait | the `poll` line, shown as it is (it already reads "2 running · plan 5h 54% (resets 14:30) · week 18%" or "… · usage limit until 03:40") |
| Rail: Running, Finished | running runs; ended runs (status done · parked · failed, with `end`) |
| Run header | `issue`, `title`, `stage`, branch `factory/issue-<n>`, link to the issue on GitHub |
| Elapsed, since last step | `startedAt`, `lastStepAt` (no idle limit yet) |
| Pipeline (direction A) | `steps`, split into rounds by `model/rounds.ts` |
| Now readout | the last step, its kind, `step` as the detail, time since `lastStepAt` |
| Activity | `activity` |
| Usage card | `costUsd`, `tokensIn`, `cachedIn`, `tokensOut`, `sessions`, `denials` |
| Halted banner / stopped | `phase` stopping or stopped |

**Rounds** (`model/rounds.ts`): a new round starts after a failed step, and when a session that already ran in this round starts again (a second review). Old rounds fold to one line when there are more than two. Steps still to come are drawn dashed from the stage's usual order (implement: gate, setup, implement, brakes, checks, push, pull request; review: review, fix, brakes, checks, push; merge: merge, brakes, checks, push; explore: explore). They are a guess and are never shown as facts: they only follow the last real step, and vanish when the real steps go another way.

### Tests and checks for `web/`

- `model/` gets plain unit tests (Vitest), written first: formats, rounds, the status line.
- Components get a few Vue Test Utils tests where they decide something (the pipeline's round folding and dashed steps, the store going offline and logged out, the theme switch). No snapshot tests.
- `npm run lint`, `npm run typecheck` (`vue-tsc`), `npm test`, `npm run build` in `web/` must pass. They need no browser and no network once `npm ci` has run.
- **Visual check, by hand:** the built page next to the prototype at 390, 1440, 2560 and 3840 wide, light and dark, before each merge. A later agent cannot do it; the owner does it on the pull request.

## Owner's changes (prepared in the plan, made by the owner)

- `.github/workflows/ci.yml`: a `web` job: `npm ci`, lint, typecheck, test, build in `web/`.
- The target file: `npm ci` in `web/` added to setup, and the four checks added to checks, so the factory runs them before every push.
- `.gitignore`: `web/dist/`. (Not protected; done in the base step.)

## Order

1. Live state gains `steps` and `activity` (server, test first).
2. `web/` set up in a session with network (Claude with the owner, not the factory): packages, lockfile, configs, the empty app building and passing its checks. The owner adds the CI and target changes.
3. Tokens, base styles, base components, icons, fonts.
4. Store, `api.ts`, composables; not-logged-in page and offline banner.
5. Shell: status bar, theme switch, warnings, rail, nav, phone tabs.
6. Live desk: header, pipeline with rounds, Now readout, activity, usage.
7. Live wide (card grid) and phone (list, run view with vertical steps).
8. Factory issues for the other screens, each with `## Depends on` its API issue: Stop button (#405, if not wired in step 6), Inbox (#406, #407, #408), History and one run (#409), Stats (#410), Settings and Access (#411). Each names the prototype functions it implements.

Steps 1–7 can be one pull request or several; each step leaves the page building and its checks passing.

## Left to the builder

- Component boundaries inside a screen beyond the list above.
- How `useLayout` reads the width (`matchMedia` or a resize listener).
- Exact ESLint rule set beyond the two recommended presets.
- The text of empty states not in the prototype.
