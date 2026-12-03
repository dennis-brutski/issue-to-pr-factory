# Cockpit — design brief for Claude Design

Paste this whole document into Claude Design. It describes what to design, for whom, with which data, and what the result must be built from.

## 1. What this is

**issue-to-PR factory** is a program that runs on one developer's Linux machine. It watches one GitHub repository. When the owner puts a label on an issue, the factory starts AI coding agents (Claude Code) in a locked-down sandbox. They write the change, the factory runs the project's tests, and opens a pull request. It runs for hours, often overnight, several issues at once.

Today it shows its work only as lines in a terminal. The **cockpit** is a web page the factory serves on `127.0.0.1`. It is for exactly one person, the owner, on a desktop screen. It shows what the factory does right now and what it did, and it lets the owner steer it: stop a run, retry it, answer a question, approve an issue.

## 2. The feeling

**Clean, modern, and a bit cool.** Think mission control for a small robot workshop: dark, calm, precise, with light used as a signal. Not a generic admin template. Not a busy gaming dashboard.

- **Dark first.** A deep blue-black background (around `#070b12` to `#0b1220`), surfaces a step lighter, hairline borders instead of heavy boxes.
- **Light means life.** Glow, motion and saturated colour are reserved for what is alive or needs the owner: a running session, an item in the inbox, a stop. Everything finished or idle is quiet: muted text, thin lines.
- **Monospace for machine facts.** Issue numbers, branches, shas, commands, tokens, durations and costs are monospace. Prose and labels are a clean sans.
- **One hero per screen.** On the live view it is the run's progress through its stages. Everything else supports it.
- **Calm density.** The owner reads this in a hurry at night. Large numbers where it matters, small dim labels, generous spacing, no walls of text.

A reference the owner liked: a dark page with a big circular pipeline in the middle (steps as nodes on a ring, completed ones in green with a check, the current one glowing cyan with a dashed line to the next, a big "8/11 RUNNING" and elapsed time in the centre), a left rail with runs grouped by repository, a token counter card top right, and a live "agent activity" list of tool calls at the bottom. Take the mood and the idea of the ring from it. **Do not copy its layout or its eleven steps.** Our factory has different stages, below.

## 3. Hard constraints

- **Built in Vue 3** (single-file components). Deliver the design as **HTML + CSS** that maps cleanly onto components, with **design tokens as CSS custom properties** (colours, spacing, radii, font sizes, shadows and glows). No images for UI, no canvas or WebGL. SVG for the ring, icons and charts.
- **Works offline.** It is served from localhost with no internet: fonts must be open and self-hostable (for example Inter or Geist for text, JetBrains Mono or Geist Mono for monospace). No CDN, no external images.
- **Desktop only:** design at **1440 × 900**. It must still work at **1280 × 800**, with nothing cut off. No mobile layout.
- **Accessible:**
  - text contrast at least WCAG AA on the dark background;
  - status is never colour alone: always an icon or a word too;
  - every action is reachable by keyboard and has a visible focus ring;
  - motion (glow pulse, dash flow) stops under `prefers-reduced-motion`.
- **Plain words.** Every label and message is short and plain, the way the terminal speaks today. Use the copy given in this brief.

## 4. Status language (use everywhere)

These match the terminal's colours, so the owner reads both the same way.

| Status | Colour | Icon | Used for |
|---|---|---|---|
| running | cyan (`~#22d3ee`) with a soft glow | ▶ or a pulsing dot | a run or session in progress |
| done | green (`~#34d399`) | ✔ | finished, pull request opened or merged |
| waiting / parked | amber (`~#fbbf24`) | ⏸ | stopped for the owner, usage-limit wait, queued |
| failed | red (`~#f87171`) | ✖ | crashed, factory error |
| draft | amber outline | ◐ | pull request opened as a draft (needs a careful look) |
| idle / pending | slate (`~#64748b`) | ○ | not started |

**Issue tags.** Each issue gets one of six hues, so the same issue keeps the same colour across the page and the terminal: orange `#ff8700`, teal-green `#5fd7af`, violet `#af87ff`, gold `#d7af00`, sky `#5fafff` and pink `#ff5faf`. Use them only for the small `#412` tag, never for status.

## 5. How a run works (what the hero shows)

An issue goes through up to **four stages**. Each stage is one run, and an issue usually goes through several runs over hours or days:

1. **explore**: optional research. Ends in a written proposal, not code.
2. **implement**: writes the change and opens a pull request.
3. **review**: reviews the pull request and fixes what it finds.
4. **merge**: merges the base branch into the pull request when they conflict.

Inside one run there are **sessions** (agent conversations) and **factory steps** (the factory's own work), in this order for implement:

`gate` (is the issue clear enough? scores it 0–100) → `setup` (install dependencies, sandboxed) → `implement` session → `checks` (lint, type check, tests) → `held-out checks` (tests the agent never saw) → `push` and pull request.

If checks fail, a `fix` session runs and the checks run again. Review has `review`, then `fix` sessions. A run can also **stop**: it parks itself and asks the owner. That is the inbox.

**The hero: a stage ring, not a fixed step count.** Show the four stages as the main ring or arc. The current stage opens up to show its sessions and steps as smaller nodes on an inner track. Mark completed ones green with a check, the current one cyan and glowing, and the rest slate. In the centre:
- the current stage name;
- the step that runs now (for example `npm test`);
- elapsed time;
- time since the last step, as a small gauge that fills towards the idle limit (25 min) and turns amber past 80 %, because a run that has gone quiet may be stuck.

## 6. Screens

The left rail is always there: the runs, then the navigation (**Live**, **Inbox** with a count badge, **History**, **Stats** and **Settings**). The status bar is always at the top.

### 6.1 Status bar (top, every screen)

One thin line, left to right:
- the repository, `acme/score-pad`;
- the factory state: `● running`, `⏸ stopping — finishing 2 runs`, or `✖ halted: <error>` in red across the whole bar;
- the next poll: `next poll in 1:12`;
- the usage limit: `plan 5h 42% · week 18%`, or during a wait `usage limit until 03:40` in amber with a countdown;
- check slots: `checks 1/1 busy`;
- warnings: `⚠ 2 warnings`, which opens them.

### 6.2 Live (home)

- **Rail, top part:** running runs, then queued ones, then the last few finished. Each row has the issue tag, a short title, the stage, a status dot and a relative time.
- **Main:**
  - header: `#412 Add a sort order to the score list`, the stage chip `implement`, the branch `factory/issue-412` → `master`, links to the issue and the pull request, and a **Stop** button (secondary, red on hover, with a confirm: "Stop #412? The run parks and keeps its work.");
  - the **stage ring** (section 5);
  - **usage card(s):** tokens in, cached share, out, cost (`≈ $3.52`), sessions, and **denied tool calls** (`2 denied`, amber when above 0, with the hint "a tool the agent tried was refused");
  - **activity feed**, bottom: the live steps of the current session, newest at the bottom, auto-scrolling, with a pause-on-hover. Each row has a status icon, the session chip (`gate`, `implement`, `fix`), the tool (`Read`, `Edit`, `Bash` or `Grep`, with an icon), its argument in mono, and the duration on the right.
- **Empty state:** "Nothing running. 3 issues wait for the next poll in 0:48." With nothing labelled at all: "Nothing to do. Label an issue `agent:implement` to start."
- **Queue:** labelled issues that have not started, each with what it waits for: `waits for #391, #392`, `waits for a free slot`, `waits for the usage limit (03:40)`.

### 6.3 Inbox

Everything that waits for the owner, newest first. Three kinds of card:

1. **Stopped run.** Issue tag and title, the stage, the reason as a short headline plus a few lines of detail (folded), and when it stopped. Actions:
   - **Retry**;
   - **Answer and retry**, which opens a text box; the answer is posted as a comment on GitHub, then the run is retried;
   - **Open on GitHub**.

   Show the **gate confidence** when the reason is "not clear enough" (`confidence 55 of 100, needs 70`) and the **rework count** (`×3`) when the issue has been round several times.
2. **Ready to approve.** An open issue the factory could build: title, first lines of the body, the labels, and anything it depends on. Actions: **Implement** (primary) and **Explore**.
3. **Setup approval.** A branch changed protected files (for example `package.json`), so setup will not run until the owner has read the change. Show the **diff of the protected files only** (unified diff, mono, green and red lines, collapsible per file), the commit sha, and then **Approve setup for `a1b2c3d`**. The button is enabled only after the diff was scrolled to the end or expanded.

Use these stop reasons in the mockups: `a check failed`, `not clear enough`, `conflicts with base`, `setup failed`, `CI failed`, `protected files (draft)`, `needs a decision (explore)`, `agent could not finish`, `stopped by you`.

Empty inbox: "Nothing waits for you."

### 6.4 History

- A **table of past runs**: issue tag and title, stage, outcome (status icon and word), sessions, duration, cost, denied calls and when. It can be filtered by stage and outcome, and searched by number or title.
- **A run's detail:** a vertical **timeline** of its sessions and factory steps with times. Each session shows turns, tokens, cost and denied calls, and opens to its steps. The outcome is at the end: pull request link, draft reasons, or the stop reason. Owner wait time is shown as a separate, hatched segment in the timeline ("waited for you 9h 12m"), so it never looks like machine time.

### 6.5 Stats

A grid of a few clear charts. Use the status colours. No 3D, no pies with more than four slices.

- **Pull requests by outcome** over the last 30 days (stacked bars per day: merged, open, draft, closed unmerged).
- **Why runs stop**, by cause (horizontal bars, sorted).
- **Time per issue: machine vs waiting for you** (two-tone bar per week).
- **Cost per day** (line or bars) with the total for the period.
- **Rework**: share of issues that needed more than one round.
- Big number tiles above the charts: `pull requests 47`, `merged 39`, `stops 18`, `cost ≈ $212`, `median time to PR 41m`.

### 6.6 Settings

Two clear groups.

1. **Operating settings (editable).** `pollSec`, `maxParallel`, `maxParallelChecks`, `model`, `gateModel`, `simpleModel`, `turns` (per session type), `sessionIdleMin`, `sessionTimeoutMin`, `checkTimeoutMin`, `maxBudgetUsd` and `confidenceThreshold`. Each row shows:
   - the name;
   - a one-line plain description;
   - the input;
   - where the value comes from (a small chip: `default`, `target`, `local.mjs` or `page`);
   - a **reset** link when the page changed it;
   - whether it applies now or at the next start.

   Validation is inline: "sessionIdleMin must be above commandMaxMin (20)".
2. **Trust settings (read-only).** `setup`, `checks`, `setupHosts`, `env`, the sandbox folders, the protected files, `owner` and `autoMerge`. Each is shown with its value, a lock icon and "change in `targets/score-pad.mjs`". The note above the group: "These decide what runs, what the sandbox can reach and what merges without you. They change only in the file."

### 6.7 System states (design each one)

- **Not logged in (401):** a centred card: "Open the link the factory printed in the terminal." with a small terminal-style example `cockpit: http://127.0.0.1:7777/?t=…`.
- **Factory offline / reconnecting:** the whole page dims slightly, and a banner reads "Factory offline — reconnecting…". Numbers freeze and do not pretend to be live.
- **Halted:** the status bar is red with the error, and every run shows "parked by the factory".
- **Usage-limit wait:** an amber banner with a countdown. The queue shows "waits for the usage limit".

## 7. Sample data (use this, keep it realistic)

- **Repository:** `acme/score-pad`, base `master`.
- **Running:**
  - `#412 Add a sort order to the score list`: implement, in the `implement` session, step `Bash npm test`, 42 min elapsed, last step 12 s ago, 1.3M in (95 % cached), 21k out, ≈ $3.52, 2 sessions, 2 denied.
  - `#415 Review: Show the dealer for each round`: review, `fix` session, step `Edit src/round.js`, 18 min, ≈ $1.10.
- **Queued:**
  - `#420 Undo the last score entry`: waits for a free slot.
  - `#423 Export a game as CSV`: waits for #420.
- **Inbox:**
  - `#398 Keep scores after reload`: stopped, `a check failed`, `npm run e2e` with 2 failing tests, ×2.
  - `#401 Support three players`: stopped, `not clear enough`, confidence 55 of 100, needs 70.
  - `#407 Bump Playwright`: setup approval, changes `package.json` and `package-lock.json`, sha `a1b2c3d4e5…`.
  - `#430 Dark mode`: ready to approve.
- **Activity rows:**
  - `Read src/score-list.js` 50 ms
  - `Grep "sortBy"` 120 ms
  - `Edit src/score-list.js` 57 ms
  - `Bash npm test` 5.3 s
  - `Bash git diff --stat` 180 ms
  - `Skill test-driven-development`
  - `Bash git commit -m "Add a sort order to the score list"` 240 ms
- **Status bar:** next poll 1:12, plan 5h 42 % · week 18 %, checks 1/1 busy, 1 warning: "setupHosts is not set: setup has the full network".

## 8. Components to deliver

Each with its states (default, hover, focus, active, disabled; running, done, waiting, failed where they apply):

1. app shell: rail, status bar, content area;
2. run row (rail) and queue row;
3. issue tag (six hues) and status pill;
4. stage ring with inner session and step track, centre readout and idle gauge;
5. usage card: tokens, cost, denied;
6. activity feed row;
7. buttons: primary, secondary, danger, ghost, icon button, plus the confirm popover;
8. inbox cards: stopped, ready, setup approval with the diff viewer;
9. answer box: textarea, post-and-retry;
10. history table, filters and search;
11. run timeline, with the hatched owner-wait segment;
12. stat tile and the five charts;
13. settings rows: editable, read-only and locked, with source chip and reset;
14. banners: offline, halted, usage wait;
15. empty states;
16. the 401 card.

## 9. Deliverables

1. **High-fidelity mockups** of Live (with the sample data), Inbox, History (list and one run's detail), Stats, Settings, and the four system states, at 1440 × 900.
2. **A small design system:**
   - tokens as CSS custom properties (colour, type scale, spacing on a 4 px grid, radii, borders, glow and shadow, motion durations);
   - the components from section 8, as HTML and CSS;
   - the icon set used (SVG; Lucide-style line icons are fine).
3. **Motion notes:**
   - the running glow pulse (slow, about 2 s);
   - the dashed flow towards the next node;
   - the feed rows sliding in;
   - number changes ticking.

   All of it must stop under reduced motion.

**Not wanted:** a light theme, mobile layouts, a marketing page, logins or user avatars (there is one user), or charts the data above cannot fill.
