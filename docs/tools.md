[← Back to the README](../README.md)

## Statistics
`npm run stats` prints, for every target in `targets/`, these sections in order: its pull requests (opened, merged, closed unmerged, still open, and how many were auto-merged and reverted), its review load, the gate, its stops grouped by reason, and agent use from the session logs; a reason without a label shows as `other:`. It only reads from GitHub. `npm run stats -- <target> --since 2026-11-01` prints one target (`--current` instead of a name: the target of the folder you are in), counting only pull requests opened and comments made on or after that day. The review load is how often you stepped in per merged pull request (each `🏭 **Rework**` comment and each stop on the pull request or its issue, whenever made) and the median time from opened to merged, for example `review          0.8 reworks or stops per merged PR · median 14h to merge`; with `--since` it covers merged pull requests opened on or after that day, and it shows `-` when none were merged. The gate section is a table of closed factory pull requests by the `gate confidence N` in their footer (70–79, 80–89, 90+, and `other` for no footer or below 70), with columns `clean` (merged without rework), `reworked` (merged after rework) and `unmerged` (closed unmerged), then counts the gate's "not clear enough" stops. A target that cannot be loaded or read prints `<target>: could not read stats: <reason>` and the exit code is 1. In a terminal, headings are bold and the notes in brackets are dim; `NO_COLOR` turns colour off.

![The output of npm run stats for one target: pull requests opened and merged, review load, the gate table, stops by reason and agent use](img/stats.png)

*`npm run stats` for one target: its pull requests, review load, gate, stops by reason and agent use.*

## Resolve stops
The `factory-resolve-stops` Claude Code skill walks you through the stops. It ships with this repo in `factory-resolve-stops/`. Start it in any Claude Code session with `/factory-resolve-stops`, or ask in words: "resolve stops", "factory inbox", "answer the factory", "what is the factory waiting for". Install it once:

1. From this folder, `ln -s "$PWD/factory-resolve-stops" ~/.claude/skills/factory-resolve-stops`, so it lives at `~/.claude/skills/factory-resolve-stops/SKILL.md`. Link `factory-approve-issues` the same way; it shares these settings.
2. Copy `factory-resolve-stops/config.example.json` to `config.json` next to it, so its settings are in `~/.claude/skills/factory-resolve-stops/config.json` (not in git).
3. Set `owner` (your GitHub login), `factoryDir` (the path to this folder) and optionally `notebookId` (a NotebookLM notebook it asks for background; `null` skips it). `currentTargetOnly: true` makes `/factory-resolve-stops` and `/factory-approve-issues` work only on the target of the folder you start Claude in.

- It lists the stops with `node stops.mjs [<target> | --current]`, per target, oldest first, with the stop, your answers since and the worktree.
- For each stop it shows what the issue wants, why the factory stopped, and a proposed reply, hand fix or relabel.
- Nothing is posted, labelled or committed until you approve that one item (approve / edit / skip). `/factory-approve-issues` ("what can the factory build next") works the same way on the open issues nothing holds back, as `node ready.mjs [<target> | --current]` lists them, and recommends implement, explore, sharpen first, leave or close for each.
- `/factory-approve-issues` lists the ready issues by GitHub's `Priority` field (Urgent to Low), then `Effort` (Low to High), and first proposes the missing values in one table for you to approve; it never overwrites a value, and a repo without the fields works as before.
