[← Back to the README](../README.md)

## Files
- `config.mjs` — shared defaults (see [*Settings you change*](settings.md)), labels.
- `local.mjs` — your own settings over those defaults (not in git).
- `targets/` — one settings file per repo.
- `prompts/` — what each agent step is told.
- `skills/` — the skills agents may use, read-only. `npm run sync-skills` copies them from your local superpowers plugin; read `git diff skills/` before you commit, since that changes what agents are told.
- `factory-resolve-stops/` — the `factory-resolve-stops` skill for you, not for agents; `stops.mjs`, the list it reads; `factory-approve-issues/` and `ready.mjs`, the skill that approves issues and its list.
- `runs/<target>/` — the agents' clone (`repo/`), the factory's own clone (`upstream.git/`), per-issue worktrees and logs, and its lock (not in git).

## Testing the factory
```sh
npm test                           # unit and behaviour tests; no network or logins needed
npm run smoke                      # proves an agent cannot escape its worktree; runs one real agent session (uses your Claude plan)
npm run smoke:checks -- <target>   # setup confined with network, as in a real run, then the checks twice without network: in an agent session's sandbox and confined by the factory; runs one real agent session (uses your Claude plan)
npm run smoke:skills               # proves agents can use the factory's skills/ and cannot change them; two short real agent sessions (uses your Claude plan)
```

## History
Design notes and plans are in [`docs/superpowers/`](superpowers/); how releases work is in [`docs/releasing.md`](releasing.md).
