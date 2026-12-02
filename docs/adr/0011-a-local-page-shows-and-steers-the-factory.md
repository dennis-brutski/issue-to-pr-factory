# 11. A local page shows and steers the factory

Date: 2026-12-03 · Status: accepted · Amends [ADR 0006](0006-development-tools-may-be-dev-dependencies.md)

## Context

The terminal shows only what runs now, in one line per event. History and stats need `stats.mjs`, and every action (retry, answer a stop, approve an issue, approve setup) means going to GitHub. The owner wants one page that shows runs live, their history and stats, and lets them steer the factory.

A page that can steer the factory is a way in. "It comes from this machine" does not prove "it comes from the owner": setup with `setupHosts: null` shares the host network (`lib/confine.mjs`), so an install script on a branch can reach `127.0.0.1`. If the page trusted localhost, an agent's change could approve itself, which ADR 0007 rules out.

## Decision

- The factory serves the page on `127.0.0.1` only, when `webPort` is set (`null`, the default, means no page). Design: `docs/superpowers/specs/2026-12-02-web-cockpit-design.md`.
- **Token.** 32 random bytes, new at every start, held in memory only: never in a file, a log line, the run folder or the page state. The terminal prints the link `http://127.0.0.1:<port>/?t=<token>`.
- **Cookie.** The first load with a valid token gets `cockpit=<token>; HttpOnly; SameSite=Strict; Path=/` and a redirect without the token, so it leaves the address bar and the history. Every request needs the cookie, reads included: logs and diffs can hold what the sandbox must not see. Tokens are compared in constant time.
- **Origin.** Every write (POST, PATCH, DELETE) also needs an `Origin` equal to the server's own address.
- **Actions do what the owner does by hand**, with the same labels and comments, so GitHub stays the record: stop (as `k`), retry, answer and retry, approve an issue, approve setup. The setup approval shows the protected diff before it posts `approve protected setup <sha>` (ADR 0007).
- **Settings.** Only operating settings can be changed on the page (`pollSec`, `maxParallel`, `maxParallelChecks`, the models, `turns`, the time limits, `maxBudgetUsd`, `confidenceThreshold`). They are saved in a gitignored `local.web.json`, applied after `local.mjs`. Settings that decide what runs, what the sandbox reaches and what merges (`setup`, `checks`, `setupHosts`, `env`, the read and write folders, the protected lists, `owner`, `triggers`, `autoMerge`, …) are shown only. The server refuses them, whatever the page sends.
- The page is Vue 3, built with Vite in `web/` (ADR 0006 as amended). `lib/` and `factory.mjs` still import only Node's standard library.
- Its state comes from the same log lines the terminal reads (ADR 0002), not from a second event system.

Considered and not taken: trusting requests from localhost without a token (setup can reach it), keeping the token in the URL (it stays in the history, and the live stream cannot send a header), reaching the page from other machines, editing `targets/` or trust settings from the page, Vue without a build step, and a page with no framework.

## Consequences

The owner opens the page only through the link the terminal printed, and again after each restart. A program running as the owner outside the sandbox can read the terminal, but it could already act as the owner through `gh`, so the page adds no new risk there. A new action or a newly editable setting needs this record changed first.
