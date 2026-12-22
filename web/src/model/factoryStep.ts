// What Live shows of the factory's own steps: a sentence for each, and what one with commands or test files runs now.
import type { RunSteps, StepDetail, StepItem } from '../types';
import { spacedDuration } from './format';

const ON_BASE = 'Runs the new and changed tests on the old code. A test that passes there does not prove the change.';
const CHECKS = "Runs the target's checks on the branch.";
const HELD_OUT = 'Tests the agents never see. Their names and output stay off this page.';

/** What each step of FACTORY_STEPS (lib/log-lines.mjs) does. */
const SENTENCES: Record<string, string> = {
  setup: "Runs the target's setup commands.",
  'waiting for a check slot': 'Another run is using the check slots. This one starts when a slot is free.',
  brakes: 'Looks at what the branch changed, and stops it if it may not be pushed.',
  checks: CHECKS,
  'checks and held-out checks': CHECKS,
  'tests on the base': ON_BASE,
  push: "Pushes the checked commit to the issue's branch on GitHub. If GitHub has a problem, it tries up to 3 times.",
  'pull request': 'Opens the pull request on GitHub.',
  'auto-merge': 'Decides whether GitHub may merge the pull request by itself.',
};

/**
 * What a factory step does, in a sentence.
 *
 * @param {string} name the step as the factory logs it
 * @returns {string | null} null for a step it does not know
 */
export const sentenceOf = (name: string): string | null => (Object.hasOwn(SENTENCES, name) ? SENTENCES[name] : null);

/**
 * A step's name in the "now" bar: `checks` with or without held-out ones, so the name leaves room for the time.
 *
 * @param {string} name
 * @returns {string}
 */
export const stepLabel = (name: string): string => (name === 'checks and held-out checks' ? 'checks' : name);

/** A step's name as the step area's title. */
export const stepTitle = (name: string): string => stepLabel(name).replace(/^./, (c) => c.toUpperCase());

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** One command or file of a finished step: `word` says how it ended, '' for a command that passed. */
type ListedItem = { name: string; word: string; tone: 'done' | 'fail' | 'none'; time: string };

/** What the step area shows of a step with commands or test files. */
export type StepView = {
  title: string;
  /** How many the step has, for the line under the title; '' while the title says it. */
  count: string;
  /** What the step or its running entry is about, or that it has no output yet. */
  note: string | null;
  /** While it runs: the finished ones folded into one line, the running one, its newest output, and what comes next. */
  live: { done: { names: string; time: string } | null; running: { name: string; time: string } | null; output: string[]; next: { name: string; more: string } | null } | null;
  /** Once it is over: every one of them. */
  list: ListedItem[];
};

const UNIT = { setup: ['Setup', 'command'], checks: ['Check', 'check'], files: ['File', 'file'] } as const;
const took = (i: StepItem) => (i.startedAt !== null && i.endedAt !== null ? i.endedAt - i.startedAt : 0);
const time = (ms: number) => spacedDuration(ms / 1000);
/** How many commands or files entries stand for: the held-out checks are one entry for all of them. */
const countOf = (items: StepItem[]) => items.reduce((n, i) => n + (i.heldOut ?? 1), 0);

function listed(kind: StepDetail['kind'], i: StepItem): ListedItem {
  if (i.startedAt === null) return { name: i.name, word: 'not run', tone: 'none', time: '' };
  if (i.endedAt === null) return { name: i.name, word: 'not finished', tone: 'none', time: '' };
  // On the old code a failing test is the good news, so neither end is marked as a failure.
  if (kind === 'files') return { name: i.name, word: i.ok ? 'passed there' : 'failed there', tone: 'none', time: time(took(i)) };
  return { name: i.name, word: i.ok ? '' : 'failed', tone: i.ok ? 'done' : 'fail', time: time(took(i)) };
}

/**
 * What the step area shows of a step that runs commands or test files.
 *
 * @param {string} name the step as the factory logs it
 * @param {StepDetail} detail
 * @param {number} now in epoch milliseconds
 * @param {boolean} running whether the step still runs
 * @returns {StepView}
 */
export function stepView(name: string, detail: StepDetail, now: number, running: boolean): StepView {
  const { kind, items } = detail;
  const [unit, word] = UNIT[kind];
  const note = kind === 'files' ? ON_BASE : null;
  const at = items.findIndex((i) => i.endedAt === null);
  // Over, or stopped at a failure: a failed command is the last one that runs.
  if (!running || at < 0 || (kind !== 'files' && items.some((i) => i.ok === false))) {
    return { title: stepTitle(name), count: plural(countOf(items), word), note, live: null, list: items.map((i) => listed(kind, i)) };
  }
  const item = items[at];
  const before = items.slice(0, at);
  const after = items.slice(at + 1);
  const started = item.startedAt !== null;
  const next = started ? after : items.slice(at);
  return {
    title: item.heldOut ? 'Held-out checks' : `${unit} ${at + 1} of ${items.filter((i) => !i.heldOut).length}`,
    count: item.heldOut ? plural(item.heldOut, word) : '',
    note: item.heldOut ? HELD_OUT : note ?? (started && !detail.output.length ? 'No output yet.' : null),
    live: {
      done: before.length ? { names: before.map((i) => i.name).join(', '), time: time(before.reduce((ms, i) => ms + took(i), 0)) } : null,
      running: item.startedAt !== null ? { name: item.name, time: time(Math.floor(Math.max(0, now - item.startedAt) / 1000) * 1000) } : null,
      output: detail.output,
      next: !next.length ? null
        : kind === 'files' ? { name: plural(next.length, 'more file'), more: '' }
          : { name: next[0].name, more: next.length > 1 ? `, then ${next.length - 1} more` : '' },
    },
    list: [],
  };
}

/**
 * What the step area shows of finished checks whose activity line is gone: every command, from steps.jsonl. Their times are not kept.
 *
 * @param {string} name the step as the factory logs it
 * @param {RunSteps['steps'][number]} step
 * @returns {StepView | null} null for a step that did not log its commands
 */
export function loggedChecks(name: string, { commands, heldOut, failed }: RunSteps['steps'][number]): StepView | null {
  if (!commands) return null;
  const names = [...commands, ...(heldOut ? [plural(heldOut, 'held-out check')] : [])];
  // A failed check that is not one of the commands is a held-out one: the last entry.
  const at = !failed ? names.length : commands.includes(failed) ? commands.indexOf(failed) : names.length - 1;
  return { title: stepTitle(name), count: plural(commands.length + (heldOut ?? 0), 'check'), note: null, live: null, list: names.map((n, i): ListedItem => ({
    name: n, word: i === at ? 'failed' : i > at ? 'not run' : '', tone: i === at ? 'fail' : i > at ? 'none' : 'done', time: '',
  })) };
}
