// What the page shows of the factory's own steps: the one table of them, for the pipeline, Live and History, and what a
// step with commands or test files runs now.
import type { STEPS, StepName } from '../../../lib/steps.mjs';
import type { HistoryIssue, StepDetail, StepItem } from '../types';
import { spacedDuration } from './format';

const ON_BASE = 'Runs the new and changed tests on the old code. A test that passes there does not prove the change.';
const HELD_OUT = 'Tests the agents never see. Their names and output stay off this page.';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A step's record in steps.jsonl, as History gets it. */
type StepRecord = HistoryIssue['runs'][number]['steps'][number];
/** A step's name in steps.jsonl; never for a step the factory does not time. */
type RecordOf<N extends StepName> = (typeof STEPS)[N] extends { record: infer R } ? R : never;
interface OnLive {
  /** The step of the stage's usual order whose place it takes: the steps after that one are still to come. null for a wait: the step before it keeps its place. */
  place: StepName | null;
  /** What it does, on Live. */
  sentence: string;
}
/** On History: the step's name in steps.jsonl, its hover, and its detail line ('' for a record written before the counts). */
interface OnHistory<R> { record: R; title: (s: StepRecord) => string; detail?: (s: StepRecord) => string }

/**
 * What the page shows of each of the factory's own steps. Its type comes from the list in lib/steps.mjs, so a step that
 * is missing, unknown or under another steps.jsonl name fails the typecheck. Only the type: that module needs Node.
 * The words are the page's, not in steps.jsonl, so runs already on disk read the same.
 */
const FACTORY_STEPS: { [N in StepName]: OnLive & ([RecordOf<N>] extends [never] ? { history?: undefined } : { history: OnHistory<RecordOf<N>> }) } = {
  setup: {
    place: 'setup',
    sentence: "Runs the target's setup commands.",
    history: { record: 'setup', title: () => "Runs the target's setup commands in the worktree, before the agent starts." },
  },
  'waiting for a check slot': {
    place: null,
    sentence: 'Another run is using the check slots. This one starts when a slot is free.',
    history: { record: 'check slot', title: () => 'Waited for a free check slot: only maxParallelChecks check runs go at a time.' },
  },
  brakes: { place: 'brakes', sentence: 'Looks at what the branch changed, and stops it if it may not be pushed.' },
  checks: {
    place: 'checks',
    sentence: "Runs the target's checks on the branch.",
    history: {
      record: 'checks',
      title: (s) => ["Runs the target's checks on the branch before the push.", ...(s.commands ?? []),
        ...(s.heldOut ? [`+ ${plural(s.heldOut, 'held-out check')}`] : [])].join('\n'),
      detail: (s) => (s.commands ? [plural(s.commands.length + (s.heldOut ?? 0), 'check'), ...(s.failed ? [`failed: ${s.failed}`] : [])].join(' · ') : ''),
    },
  },
  'tests on the base': {
    place: 'checks',
    sentence: ON_BASE,
    history: {
      record: 'testFiles',
      title: () => "Runs the branch's new and changed test files on the base branch's code, one file at a time. "
        + 'A test that passes there does not show the change works.',
      detail: (s) => (s.files === undefined ? ''
        : [plural(s.files, 'test file'), `${s.passed ?? 0} pass on the base`, ...(s.timedOut ? [`${s.timedOut} timed out`] : [])].join(' · ')),
    },
  },
  push: { place: 'push', sentence: "Pushes the checked commit to the issue's branch on GitHub. If GitHub has a problem, it tries up to 3 times." },
  'pull request': { place: 'pull request', sentence: 'Opens the pull request on GitHub.' },
  'auto-merge': {
    place: 'auto-merge', // in no order: it is last, after the pull request
    sentence: 'Decides whether GitHub may merge the pull request by itself.',
    history: { record: 'auto-merge', title: () => "Whether the pull request was handed to GitHub's auto-merge, and why not." },
  },
};

/** The text of the checks when held-out ones run too. */
const WITH_HELD_OUT: (typeof STEPS)['checks']['withHeldOut'] = 'checks and held-out checks';

/**
 * A step's name in the "now" bar and in the table: `checks` with or without held-out ones, so the name leaves room for the time.
 *
 * @param {string} name
 * @returns {string}
 */
export const stepLabel = (name: string): string => (name === WITH_HELD_OUT ? 'checks' : name);

const isStep = (name: string): name is StepName => Object.hasOwn(FACTORY_STEPS, name);
/** The table's row for a step as the factory logs it; undefined for a step it does not know. */
const rowOf = (name: string) => {
  const label = stepLabel(name);
  return isStep(label) ? FACTORY_STEPS[label] : undefined;
};

/**
 * The step whose place in the stage's usual order a factory step takes.
 *
 * @param {string} name the step as the factory logs it
 * @returns {string | null} null for a wait, which has no place; an unknown step's own name
 */
export const placeOf = (name: string): string | null => {
  const row = rowOf(name);
  return row ? row.place : name;
};

/**
 * What History shows of a timed step: its name, its hover and its detail line.
 *
 * @param {StepRecord} s its record in steps.jsonl
 * @returns {{ name: string, title: string, detail: string }} an unknown step keeps its raw name and has no hover
 */
export function historyStep(s: StepRecord): { name: string; title: string; detail: string } {
  const [name, row] = Object.entries(FACTORY_STEPS).find(([, { history }]) => history?.record === s.step) ?? [s.step];
  return { name, title: row?.history?.title(s) ?? '', detail: s.result ?? row?.history?.detail?.(s) ?? '' };
}

/**
 * What a factory step does, in a sentence.
 *
 * @param {string} name the step as the factory logs it
 * @returns {string | null} null for a step it does not know
 */
export const sentenceOf = (name: string): string | null => rowOf(name)?.sentence ?? null;

/** A step's name as the step area's title. */
export const stepTitle = (name: string): string => stepLabel(name).replace(/^./, (c) => c.toUpperCase());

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
