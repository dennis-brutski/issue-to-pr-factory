# Live session steps

## Why

While a session runs, the terminal shows `implement · started` and nothing else until it ends. #228 ran for a long time and the owner could not tell why: the agent was waiting on a connection test that had no timeout. The owner wants to see, at any moment, **which step each running session is on and how long it has been on it**, so a session stuck on one step is obvious at a glance.

## Goals

- On a terminal: a live footer under the scrolling log, one line per running session: issue, stage, how long the session has run, the current step with an icon, and how long that step has run.
- A step that runs long is marked in the footer, and also leaves a line in the log, so it can still be seen after scrolling or in a log file.
- When the output is not a terminal (piped, written to a file): no footer, only the long-step log lines.

## Non-goals

- Stopping or timing out only the stuck step; a session can be stopped by hand as a whole (below). A time limit per command is a separate issue (Claude Code's `BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS`).
- Steps of the factory's own work (setup, checks, held-out checks). They have their own timeouts. A later issue if needed.
- Stopping a session from GitHub or from another terminal.
- A log line for every step. Four sessions of about 30 steps each would bury the log.
- Showing the agent's thinking text or tool output.

## Anti-goals

- The footer must never break the log: no torn lines, no footer left behind in the scrollback, no garbage when the terminal is narrow or resized.
- Agent-written text (a command, a file path) must never reach the terminal raw. It can hold escape codes that move the cursor, change the title or worse.

## Constraints

- `lib/agent.mjs` is protected: the issue lists it under `## Protected files that change`, so the pull request is a draft.
- ADR 0002: the screen reads log text, not events. The long-step lines are log text like any other. The footer reads its steps from log lines too (see below), so there stays one way in.
- No dependencies: plain ANSI escape codes, no terminal library.
- Existing screen tests pass `show()` log text; they keep working unchanged.

## Approaches considered

- **A. Live footer** redrawn in place under the log. You see every session's current step at any moment. New terminal code, and needs a fallback when the output is not a terminal.
- **B. Long-step log lines only**: a line when a step runs longer than a threshold, repeated. Small, works in files, but you see only slow steps, and must scroll to find a session's current step.
- **Picked: A plus B** (owner's choice). The footer answers "what is it doing right now"; B's lines keep a record of slow steps and cover output that is not a terminal.

## The design

### Where the steps come from

`claude` is run with `--output-format stream-json --verbose` instead of `--output-format json`. It then writes one JSON object per line while it works. The last line, `{"type":"result", …}`, holds what `--output-format json` returned before, so `interpret` and `usageOf` read that line.

`lib/exec.mjs` `run` gets an option to hand each stdout line to a callback as it arrives. `runAgent` turns lines into steps:

| Stream event | Step |
|---|---|
| assistant message with a `tool_use` of `Bash` | `⚙ <command>` (first line of it) |
| `tool_use` of `Read`, `Grep`, `Glob` | `📖 <path or pattern>` |
| `tool_use` of `Edit`, `Write`, `NotebookEdit` | `✏ <path>` |
| any other `tool_use` (`Skill`, `TodoWrite`, …) | `🔧 <tool name>` |
| `tool_result` arrives, or the session starts | `🧠 thinking` (the model's turn) |

Paths are shown relative to the worktree. The text is cut to fit and stripped of control characters and escape codes before it goes anywhere.

The session's log file holds the whole stream, as it holds the whole result today.

### How the steps reach the screen

The session code in `lib/stages.mjs` (where `session started` / `session ended` are logged) gets each step and logs it as text:

```
#228 implement step: ⚙ node test/conn.test.mjs
```

`lib/screen.mjs` never prints `step:` lines. On a terminal it stores the newest step per issue with the time it arrived and draws the footer from it; `session ended` and the run's end remove the issue from the footer. Off a terminal it drops them.

### The footer (terminal only)

```
17:36:22  #221 │ ▶ implement started (Pass the explore write-up …)
17:37:03  #221 │   gate      · 9 turns · 29s · …
──────────────────────────────────────────────────────────────
#218 implement  4m 47s │ ⚙ npm test                        2m 10s
#221 implement     35s │ ✏ lib/stages.mjs                     3s
#228 implement 23m 02s │ ⚙ node test/conn.test.mjs   ⚠  19m 40s
```

- One line per running session, sorted by issue number, the issue tag in its colour as in the log. A rule line above it.
- Session time: since `<stage> session started`. Step time: since the step arrived.
- From 2 minutes on one step: a yellow `⚠` and the step time in yellow.
- Redrawn once a second, and around every log line: the footer is erased, the log line printed, the footer drawn again, so log lines never mix with it.
- Each footer line is cut to the terminal width; on resize the next redraw uses the new width.
- No running session: no footer. On exit (Ctrl-C, stop) the footer is erased.
- Off when the output is not a terminal, and when `NO_COLOR` or a dumb terminal could not show it right (builder's call on the exact test).

### Long-step log lines (terminal and file)

When one step has run for 2 minutes, and then every 5 minutes while it still runs, the session code logs:

```
17:39:20  #228 │   implement · ⏳ 2m on: ⚙ node test/conn.test.mjs
17:44:20  #228 │   implement · ⏳ 7m on: ⚙ node test/conn.test.mjs
```

Shown like a session line (indented, no icon of its own), yellow. A timer per session does this; it stops when the step changes or the session ends.

### Stopping a session from the footer (terminal only)

A session stuck on one step for 10 minutes can be stopped by hand, without stopping the factory.

```
#228 implement 23m 02s │ ⚙ node test/conn.test.mjs   ⚠  19m 40s
stop which session? #228▏            (Enter stops it, Esc cancels)
```

- Press `k`: the footer's last line asks `stop which session? #`. Type the issue number, Enter. Esc, or a number with no running session, cancels and says so in that line.
- The factory kills that session's process group (`claude`, its sandbox and everything it started), as `run` already does on a timeout (`killGroup` in `lib/exec.mjs`). `run` gets a way to be stopped from outside (an `AbortSignal`, for example) and reports that it was stopped, not timed out.
- The session fails with the reason `stopped by you`, and the run stops like any other stop: a log line `#228 implement parked: …stopped by you during the implement session`, the stop comment on GitHub, `agent:needs-human`, the worktree kept as it is. Removing the label starts it again.
- Only the session is stopped, never the whole run's other stages and never other issues.
- For keys to arrive one at a time the terminal is put in raw mode while the footer is shown. Ctrl-C then arrives as a key: the factory treats it exactly as today's `SIGINT` (first: finish what runs; second: kill). On exit, and on a crash, the terminal is put back to normal mode.
- Off a terminal there is no key input; stopping by hand stays as today (Ctrl-C twice stops everything).

## Left to the builder

- The exact stream-json shapes (check against the real CLI; keep `fakes/claude.mjs` in step).
- How `run` hands lines over while still collecting all of stdout.
- Footer drawing details: cursor codes, when to skip a redraw, keeping it to one write per redraw.
- Thresholds as constants (2 min, 5 min), not config.

## Tests

- `lib/agent.mjs`: `buildArgs` gives `stream-json --verbose`; `interpret` reads the last `result` line of a stream; a stream maps to the steps in the table; control characters are stripped.
- `lib/usage.mjs`: `usageOf` reads a stream log.
- `lib/screen.mjs`: `step:` lines are never printed; the footer shows session and step time, the `⚠` from 2 minutes, and goes away when the session ends; off a terminal nothing is drawn.
- Stopping: `k`, a number and Enter kill only that session's process group; the run stops with `stopped by you`; Esc and an unknown number change nothing; Ctrl-C in raw mode acts as today; the terminal is back in normal mode on exit.
- Session code: the long-step line at 2 minutes and every 5 after, with a fake clock.
- `fakes/claude.mjs` writes a stream; a behaviour test sees a long-step line in the piped output.

Tests that change: `test/agent.test.mjs` (`buildArgs`, `interpret` read the new format), `test/usage.test.mjs` if it feeds `usageOf` the old format, and the behaviour fakes.
