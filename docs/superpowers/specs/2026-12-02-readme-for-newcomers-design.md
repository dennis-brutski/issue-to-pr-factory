# A README for someone who just found the repo

## Intent

The README is 314 lines and 19 sections. A stranger who lands on it meets the
long risk list, the run flow, the stop table and the settings tables before
they know whether the factory fits them. They should be able to answer three
questions from the README alone: what is this, what does it risk, and how do I
get a first pull request out of it.

The reader we write for is the person who has just found the repo, not the
owner coming back after a few weeks. The owner still finds everything, one link
away.

## Goals

- A README of about 120 lines that takes a newcomer from "what is this" to a
  first pull request.
- The reference material lives in `docs/`, one file per topic, linked from the
  README.
- Nothing is lost and no fact is reworded on the way: sections move as they are.
  Only the README's own text is rewritten.
- The risks stay visible on the first screen, shorter, with the full list one
  link away.

## Non-goals

- A docs site or any build step (no dependencies, ADR 0006).
- Keeping a test for every sentence of the README.
- Rewriting the content of the moved sections.
- Changing any behaviour of the factory.

## Anti-goals

- Hiding a risk to make the README friendlier. A shorter risk list that drops
  a risk is a failure.
- A README that needs three clicks before the factory runs.

## Constraints

- `test/readme.test.mjs` pins the README text: section names, diagrams,
  screenshots, the settings tables against `config.mjs`, a 350-line cap. The
  owner thinks tests on README text are questionable: **tests about the README
  may be removed** when they stand in the way, and the builder need not move
  them. This covers only tests that check README or doc wording. Tests in that
  file that check something else stay: the two skills' `SKILL.md`, the
  containment smoke count, `GLOSSARY.md`, the startup-warning text from
  `lib/startup.mjs`. Move those to a better-named file if needed, unchanged.
- `SECURITY.md` and three messages in `lib/` (`lib/loop.mjs:228`, `:231`,
  `lib/settings.mjs:104`) name README sections. Their links must still land.
- Protected files (`AGENTS.md`, `docs/adr/`, `prompts/`, ...) are not touched.
  `test/readme.test.mjs` is not protected, but a pull request that changes an
  existing test is a draft unless the issue lists it under
  `## Tests that change`.

## Approaches

1. Short README, one doc per topic (~70 lines). Cleanest first screen, but the
   newcomer must open links before the factory works.
2. **Medium README that keeps the path to a first pull request (~120 lines),
   reference in `docs/`.** Chosen.
3. Docs site on GitHub Pages. Needs a build and hosting; against the no-tooling
   rule.

Chosen because a stranger's real question is whether it works for them and what
it risks; the path to a first pull request is the answer, so it stays.

## Design

The README keeps, in this order:

1. Title, badges, the two-paragraph description, the two guarantees, "nothing to
   `npm install`".
2. A day with the factory: diagram and terminal screenshot.
3. Trust model (4 bullets) and Risks you accept, each risk cut to one short
   line. The long "two runs at once" paragraph and the full text move to
   `docs/confinement.md`.
4. Getting started and Use, as today.
5. Labels: the four labels you set; the three the factory sets in one line.
6. "More": a short list of links to the docs below.
7. License.

Moved to `docs/`, each section as written:

| File | Takes |
|---|---|
| `docs/how-a-run-works.md` | How a run works, with the run diagram, auto-merge, usage limit, live footer |
| `docs/when-it-stops.md` | When it stops (`agent:needs-human`) |
| `docs/targets.md` | Targets, placeholders, Startup warnings |
| `docs/settings.md` | Settings you change |
| `docs/confinement.md` | Confinement and brakes, the full risk list |
| `docs/tools.md` | Statistics, Resolve stops |
| `docs/development.md` | Files, Testing the factory, History |

Each doc starts with a one-line "back to the README" link.

Order of work, one pull request each, the README staying valid after every one:
move one doc (text and the tests that check it), then the next. The last step
rewrites the README itself and lowers the line cap from 350 to the new length.

In `test/readme.test.mjs`, tests of README or doc wording are deleted, not
moved. Tests of other things stay (see Constraints). One check is worth
keeping, since a broken link is a real fault: every relative link in the README
and `docs/*.md` points to a file that exists.

## Left to the builder

Exact wording of the shortened risks (each keeps its meaning), the final line
count, whether the split test file is one file or one per doc, and the order of
the moves after the first.

## My calls (you did not decide these)

- Seven doc files, named as above.
- Incremental pull requests, not one big one.
- The first-screen risk test (six lines with ⚠) stays, with the lines shorter.
- No change to `SECURITY.md` wording beyond its link.
