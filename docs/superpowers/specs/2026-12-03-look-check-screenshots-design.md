# Screenshots in the review: the cockpit page's look check (#432)

## Why

Agents cannot see the cockpit page, so today only the owner notices when it drifts from Claude Design's prototype
(`docs/prototype/cockpit.html`). The review session should notice it too.

## Goals

- `npm run shots` in `web/` saves the page and the prototype at 390 × 844, 1440 × 900, 2560 × 1440 and 3840 × 2160, light and dark: 16 PNGs in `web/shots/`, with no network.
- A review of a change in `web/` runs it, compares each page/prototype pair and reports what differs.

## Not doing

- Listing the screenshots in the pull request: they stay in the worktree for the owner to open.
- The factory making the screenshots itself as its own step (option B below). Maybe later.
- Downloading Chromium in setup.

## Approaches

- **A. The review session runs `npm run shots` itself (picked).** No factory code changes; the shots always show the code under review. Relies on the review running it.
- **B. The factory makes the shots as a step before the review.** Cannot be skipped, but more code and another step to keep in order. Later, if A proves unreliable.

The issue's "shots run after the checks" does not work: in an implement run the review comes before brakes and checks.

## Design

1. **`web/`:**
   - `playwright` 1.61.1 as an exact dev dependency: the version the Gin Rummy target uses, so the Chromium build already in `~/.cache/ms-playwright` fits.
   - `"shots": "vite build && node scripts/shots.ts"` (Node 26 strips the types).
   - `scripts/shots.ts`: serves `dist/` and a fake `/api/events` with `node:http` on a port the OS picks; the stream sends one fixed `CockpitState` from `scripts/shots-state.ts` (two running runs, one in its second round, one ended run, a warning). Opens the page and `../docs/prototype/cockpit.html` at each size with `colorScheme` light and dark, and saves `shots/<page|prototype>-<width>-<light|dark>.png`. Launches Chromium with `--no-sandbox` when `PW_CHROMIUM_NO_SANDBOX` is set.
   - `web/shots/` in `.gitignore`; `web/tsconfig.json` includes `scripts/`.
2. **The target (`targets/issue-to-pr-factory.mjs`, local):** `env` gets `PW_CHROMIUM_NO_SANDBOX: '1'`; `sandboxRead: ['~/.cache/ms-playwright']`. Setup, `setupHosts` and `setupWrite` stay as they are. This is the Gin Rummy target's pattern.
3. **`prompts/review.md`** (shared by every target): one sentence: when `AGENTS.md` names a look check for files the diff changes, run it and report what its screenshots show as findings.
4. **`AGENTS.md`:** the look check for `web/`: run `npm --prefix web run shots`, read each page shot with its prototype shot, report differences in spacing, colour, type, and text cut off or overflowing. Parts the page has not built yet are not a finding.

## Safety

Chromium runs without its own sandbox, inside the agents' sandbox (no network, home hidden, writes only to the worktree), and opens only the built page and the local prototype. The browser is installed by the owner and only readable by sessions, setup and checks; setup gets no new host. A Playwright bump is a change to the protected `web/package.json`, and the owner installs the matching Chromium once by hand.

## Checks

- `npm run shots` makes 16 PNGs inside the agents' sandbox.
- One real review session on a branch with a deliberately wrong colour reports it.
- The repo's checks pass.
