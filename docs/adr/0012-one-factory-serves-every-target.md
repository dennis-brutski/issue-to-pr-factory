# 12. One factory serves every target

Date: 2026-12-18 · Status: accepted, not built yet · Replaces the "one factory per repo" choice of `docs/superpowers/specs/2026-11-17-multi-target-design.md`

## Context

Since the multi-target design (2026-11-17), each target runs as its own factory: `npm start -- <target>`, with its own process, lock, terminal and cockpit link. That design chose this over one process for all repos because it meant less code. It named the cost: two running factories can mean four agent sessions on one Pro plan.

The owner now starts one terminal per project to keep every project moving, and the number of projects keeps growing. That does not scale. It also brings the cost named above: each factory has its own `maxParallel`, so the parallel runs of all factories add up on the same plan. Each has its own usage-limit wait, so when one factory hits the plan's limit the others keep starting sessions. The owner keeps one terminal and one cockpit link open per target, and the second factory finds the cockpit's port taken.

## Decision

- One factory process serves every target. One start, one lock, one terminal, one cockpit.
- The parallel limit and the usage-limit wait belong to the factory, not to a target: they hold across all targets.
- A target keeps what makes it safe on its own: its run folder, clones and worktrees, its settings file in `targets/`, its setup, checks, held-out checks and sandbox reads. Nothing of one target reaches another target's agents, setup or checks.
- Settings for one target that live in `local.mjs` go into a part of it named for that target. `local.mjs` no longer reads the command line to find the target.
- The cockpit shows every target's runs, inbox, history and stats, each item marked with its repo. An issue is known by its repo and number, never by number alone.
- An error from one target halts only that target (#651).

Considered and not taken: keeping one factory per target and building one page that shows them all (the parallel runs and usage-limit waits would still not be shared), and a limit per target on parallel runs (none is needed until one target is seen taking every slot).

## Consequences

The design of the change goes in a spec under `docs/superpowers/specs/`. Until it is built, the README and `docs/targets.md` still describe one factory per target. Once it is built, `npm start -- <target>` and its port warning go away.
