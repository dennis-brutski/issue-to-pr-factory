# Working in this repo

issue-to-pr-factory: a dependency-free Node program, started by hand, that turns
labelled GitHub issues of one target repo into checked pull requests, with
Claude Code agents confined in a sandbox.

## Commands

```sh
npm test          # unit and behaviour tests (node --test) with a coverage floor, about 30 seconds; no network or logins needed
npm run lint      # Biome; warnings fail too
npm run typecheck # tsc on the .mjs files (checkJs, not strict)
npm run deadcode  # knip: unused exports, files and dependencies (`npm --prefix web run deadcode` for web/)
npm run smoke     # for the human, not agents: one real Claude session checks 10 ways out of the worktree are closed (uses Claude usage)
```

Needs Linux with `bwrap` and Node (tested on 26). Tests that need real bwrap or network skip themselves where those are missing.

`npm test`, `npm run lint`, `npm run typecheck` and `npm run deadcode` must pass before any change is done, once each is a check of this repo (see `.github/workflows/ci.yml`).

## Where things go

| Path | What |
|---|---|
| `lib/eligibility.mjs`, `lib/brakes.mjs`, `lib/names.mjs`, `lib/startup.mjs`, `lib/ready.mjs`, `lib/auto-merge.mjs` | Pure decisions: who may trigger, what a diff may contain, issue ↔ branch ↔ worktree names, startup warnings, which open issues are ready to approve, whether a pull request is auto-merged. No I/O. |
| `lib/github.mjs`, `lib/workspace.mjs`, `lib/agent.mjs`, `lib/confine.mjs`, `lib/checks.mjs` | Thin adapters around `gh`, `git`, `claude` and `bwrap`. |
| `lib/verify.mjs` | Judges a branch: what stops a push, what makes a pull request a draft. |
| `lib/stages.mjs`, `lib/loop.mjs`, `factory.mjs` | The stages of one run, the poll loop, the entry point. |
| `lib/settings.mjs`, `config.mjs`, `targets/` | Shared defaults and one settings file per target repo. |
| `prompts/` | What each agent session is told. `_rules.md` and `_commit.md` are shared. |
| `test/*.test.mjs` | Unit tests, one file per `lib/` area. |
| `test/fakes/workspace.mjs` | The in-memory workspace the stage and loop unit tests share; pass the methods a test cares about. |
| `test/fakes/tmp.mjs` | `tempDir(prefix)`: the only way a test makes a temp folder; it is deleted when the test file ends. A test fails on a direct `mkdtempSync`. |
| `test/behavior/` | The real `factory.mjs` against a fake `gh` and fake `claude` (`fakes/`), driven through `world.mjs`. |
| `smoke/` | Live checks with real Claude. |
| `docs/adr/` | Decisions already made, and why. |
| `GLOSSARY.md` | The factory's own terms, in one or two plain lines each. |

## Rules

1. **Test first.** Write a failing test, see it fail, then write the code. Decisions get a unit test; anything the factory does end to end gets a behaviour test in `test/behavior/`.
2. **No dependencies.** Running the factory needs Node's standard library, `gh`, `git`, `bwrap`, `claude` only. Development tools are pinned `devDependencies` (see `docs/adr/0006`); never add a runtime dependency or a new dev dependency.
3. **A new `gh` call needs the fake to learn it.** The fake `gh` in `test/behavior/fakes/gh.mjs` refuses unknown commands; add the command there and a contract test in `test/behavior/fake-gh.test.mjs` that runs the real adapter against it. Add lines to these files; do not change or remove existing ones. A new workspace method goes into `test/fakes/workspace.mjs` as well; a test checks both have the same methods. The same goes for a new agent session: make sure `sessionOf` in `test/behavior/fakes/session.mjs` recognises its prompt's first line.
4. **Never loosen confinement.** Do not touch the protected files: `lib/agent.mjs`, `lib/brakes.mjs`, `lib/checks.mjs`, `lib/confine.mjs`, `lib/eligibility.mjs`, `lib/names.mjs`, `lib/workspace.mjs`, `lib/verify.mjs`, `lib/auto-merge.mjs`, `lib/prompts.mjs`, `lib/proxy.mjs`, `lib/proxy-bridge.mjs`, `sync-skills.mjs`, `prompts/`, `skills/`, `config.mjs`, `package.json`, `package-lock.json`, `biome.json`, `tsconfig.json`, `targets/`, `smoke/`, `docs/adr/`, `AGENTS.md`, `.github/`. Change or delete an existing test only when the issue's change needs it (a new signature, message or behaviour the issue changes, logic it removes), and only as much as that needs. Never weaken a test to make it pass: no removed assertions, looser expected values, `try`/`catch` around a failure or early `return`. Add new test cases to the test file they belong in. Name every changed or deleted test and why in your report. The pull request is a draft unless the issue lists that test file under `## Tests that change`. You may change a protected file the issue lists under `## Protected files that change`; the pull request is then a draft. If the right fix needs a protected file the issue does not list, don't work around it: stop and say which file and why.
5. **Small, readable changes.** Match the style of the file you are in. No drive-by refactors.
6. **Plain wording.** Comments, log lines and GitHub comments are read by one person in a hurry: short sentences, no jargon.
7. **Read the decisions.** Before changing a module, read the records in `docs/adr/` that concern it. Do not undo a recorded decision; if your change needs to, stop and say which record and why.
8. **JSDoc on exports you touch.** An exported function you add or change gets a JSDoc block: one summary line, then `@param` and `@returns` types. Describe only what the code can't show: what `null` or empty means, side effects (writes files, calls `gh`, pushes), what it throws. Don't repeat the name or the types.

## Look check

For a diff that changes `web/`, the review compares the cockpit page with Claude Design's prototype:

1. Run `npm --prefix web run shots`. It saves `web/shots/page-<width>-<theme>.png` and `web/shots/prototype-<width>-<theme>.png` for widths 390, 1440, 2560 and 3840, light and dark. Save your own screenshots and combined sheets in `web/shots/` too.
2. Read each page screenshot with the prototype screenshot of the same width and theme.
3. Report each difference in spacing, colour, type, or text cut off or overflowing, as a finding that names the width, the theme and the part of the page.

The two show different data, so different numbers or names are not a finding. Neither is a part the page has not built yet.

## Commits

- Short imperative subject, as in the history: "Run setup and checks confined in bwrap".
- No trailers of any kind: no co-author lines, no "generated with", no session links.
