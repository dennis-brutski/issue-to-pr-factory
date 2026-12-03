# Use fewer tokens per run

## Why

On 2026-12-03 four parallel runs used a third of the 5h plan window in three minutes, and the limit then stopped three
implement sessions halfway. The logs of that run (21:52 on) show where the tokens went, at list price about $13.80:

| | cache reads | cache writes | output |
|---|---|---|---|
| share of the cost | 42% | 38% | 20% |

- The cache is not breaking: within a session every token is written once (#424's implement wrote 151k for a 157k
  context). But every write is a 1-hour write, billed at 2× input instead of 1.25× for a 5-minute one, though a
  session's calls are seconds apart.
- Each session starts at about 16k tokens of system prompt and tools, re-read on every call (about 60 per implement).
  It lists tools the agents never use.
- An issue that stopped at the usage limit runs its gate again after the reset, on an issue that has not changed.

The goal is fewer tokens for the same work, **without changing who writes or reviews the code**.

## Goals

1. Conversation turns are cached for 5 minutes; the system prompt and tools stay cached for 1 hour.
2. Agent sessions no longer load tools they never use.
3. A gate is not run again when the issue has not changed since a gate passed on it.

## Non-goals

- Smaller issues. A second session pays the same ~65k start (system prompt plus reading the code) and its own gate and
  review, so splitting costs more than it saves below ~200k context.
- Any change to the models: the second review stays on `model`; `simpleModel` keeps today's rule (only gate-rated
  `simple` issues). Quality comes first.
- Throttling starts by plan usage. A separate change.

## Anti-goals

- Any loosening of confinement. Removing tools only narrows what a session can do.
- A reused gate answer that hides a change the owner made: any edit to the title, body or the owner's comments must
  start a fresh gate.

## Approaches considered

- **One spec, two factory issues** (chosen): one protected issue for everything in `lib/agent.mjs` (cache and tools),
  one for gate reuse in the stages. Each fits one session.
- One issue for all three: larger and half protected, so the whole pull request becomes a draft.
- Ideas dropped in the conversation: a second review on Sonnet, and Sonnet drafts for `normal` issues. Both trade
  quality for tokens.

## Issue 1: cache the conversation for 5 minutes, drop unused tools

Protected file that changes: `lib/agent.mjs`. Tests that change: `test/agent.test.mjs` (the args and env it builds).

**Cache.** Claude Code 2.1.336 has `CLAUDE_CODE_MESSAGES_PROMPT_CACHE_TTL`: set to `5m`, the conversation is cached for
5 minutes and everything else keeps the main TTL (1 hour on a subscription). Found in the claude binary, not in the
docs; the help text of the related `promptCacheTtl` setting reads "Unset = automatic: 1 hour on a Claude subscription
…; the `CLAUDE_CODE_PROMPT_CACHE_TTL` environment variable takes precedence."

- Add `CLAUDE_CODE_MESSAGES_PROMPT_CACHE_TTL: '5m'` to the fixed env in `runAgent`, next to
  `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS`.
- Check first that it does what it says: run one short session with it and read the result line's
  `cacheCreationEphemeral5mInputTokens` and `cacheCreationEphemeral1hInputTokens`. Expected: the 1h part is about the
  system prompt and tools (~16k), the 5m part the rest. If everything still lands in 1h, stop and report; do not fall
  back to `FORCE_PROMPT_CACHING_5M` without the owner.
- A command longer than 5 minutes (checks can run up to `commandMaxMin`) lets the conversation expire, and the next call
  writes it again. That is rare and still cheaper than paying 2× on every write.

**Tools.** The session's init line lists `DesignSync`, `EnterWorktree`, `ExitWorktree`, `McpTaskCheck`, `NotebookEdit`,
`PushNotification`, `RemoteTrigger`, `SendMessage` and `TaskStop`, none of which an agent here uses.

- Add them to `ALWAYS_DISALLOWED`. Keep `Bash`, `Read`, `Edit`, `Write`, `Skill` (the factory's skills),
  `StructuredOutput` and `ToolSearch`.
- The init line also lists about 50 skills and commands from Claude Code itself (`dataviz`, `claude-api`, `design`, …).
  Measure how many tokens their listing costs. If there is a setting that keeps only the factory's own skills (from
  `cfg.skillsDir`), use it; if not, report the number and leave them.
- Report the first call's input tokens (`input + cache read + cache write`) of a gate session before and after.

**Shared start (look, then decide).** Sessions share only the first ~5.7k tokens; the next ~10k are written again per
session. Find what differs (the worktree path, git status, the date). If one setting makes it the same for every
session, add it; otherwise report what differs and change nothing.

## Issue 2: reuse a passing gate on an unchanged issue

Not protected: `lib/stages.mjs` and a small new pure helper.

- When a gate lets a run go on, save its answer with a key in the issue's log folder (`run.logs`): `gate-pass.json`,
  `{ key, at, gate }`.
- The key is a hash of what the gate read about the issue: title, body, the owner's comments and the write-up, as
  `promptInput` (`lib/eligibility.mjs`) gives them. Not the base commit (see below).
- Before an implement gate: when that file exists and its key matches, skip the session and use the saved answer for
  `gateDecision`, so the model choice, the footer and auto-merge see the same difficulty, files and confidence.
  `gateDecision` runs again, so a changed `confidenceThreshold` or a new `lastStop` still counts.
- Log one line: `#<n> gate · reused the passing gate from <time>`.
- A gate that stops the run deletes the file. A stop or answer from the owner changes the comments and so the key.
- Behaviour test: an issue stopped at the usage limit runs again with no gate session; one whose body changed runs a
  gate.

**Decided by Claude, check while reading:**

- The key ignores the base commit. After the usage-limit wait the base has often moved, so including it would make the
  reuse rare. A claim the base no longer supports shows up in implement or the review.
- No expiry. The key covers everything the owner can change.
- Only `implement` gates are reused. `explore` has no gate.

## What the builder decides

The file format details, the hash function (`node:crypto` sha256), and the test names.

## How we know it worked

From the logs of the next comparable run:

- cache writes split into 5m and 1h, with 1h about the system prompt only;
- a gate session's first call is smaller than 16k;
- no gate session on a run that follows a usage-limit stop.
