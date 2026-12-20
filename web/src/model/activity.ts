// The tool of an activity line, from the icon the factory puts in front of it (lib/agent.mjs).
import type { Activity, Run } from '../types';

export type Tool = 'Read' | 'Bash' | 'Edit' | 'thinking' | 'factory' | 'other';

const ICONS: [string, Tool][] = [['📖', 'Read'], ['⚙', 'Bash'], ['✏', 'Edit'], ['🧠', 'thinking']];

/**
 * Which tool an activity line shows, and the text after its icon. A line without a known icon is `other`, with its whole text.
 *
 * @param {Activity} entry
 * @returns {{ tool: Tool, arg: string }}
 */
export function toolOf(entry: Activity): { tool: Tool; arg: string } {
  if (entry.session === 'factory') return { tool: 'factory', arg: entry.text };
  for (const [icon, tool] of ICONS) {
    if (entry.text.startsWith(icon)) return { tool, arg: entry.text.slice(icon.length).trim() };
  }
  return { tool: 'other', arg: entry.text };
}

/**
 * A step's command, and what it does in the agent's words: the "# …" line that `stepOf` (lib/agent.mjs) puts before a
 * command. A command loses its icon; any other step keeps it.
 *
 * @param {string} text the step as the factory logs it
 * @returns {{ title: string, command: string }} title: '' when the step has no description
 */
export function commandOf(text: string): { title: string; command: string } {
  const m = text.match(/^⚙ (?:# (.*)\n)?([^]*)$/);
  return m ? { title: m[1] ?? '', command: m[2] } : { title: '', command: text };
}

/**
 * The lines a closed command shows: the first ones, stopping after a line that opens a heredoc, since its text follows.
 *
 * @param {string} command
 * @param {number} max how many lines at most
 * @returns {string}
 */
export function closedLines(command: string, max: number): string {
  const lines = command.split('\n').slice(0, max);
  const heredoc = lines.findIndex((l) => /(?<!<)<<(?!<)/.test(l));
  return (heredoc < 0 ? lines : lines.slice(0, heredoc + 1)).join('\n');
}

/**
 * A step in a few words, for one short line: a command's description, else its first line.
 *
 * @param {string} text the step as the factory logs it
 * @returns {string} with the step's icon
 */
export function shortText(text: string): string {
  const { title, command } = commandOf(text);
  return `${text.startsWith('⚙ ') ? '⚙ ' : ''}${title || command.split('\n')[0]}`;
}

/**
 * A step's full text, as the step area shows it: a command's description and every line; a Read or Edit its path; a
 * factory step its command with a "$".
 *
 * @param {Activity} entry
 * @returns {{ tool: Tool, title: string, lines: string[] }} title: '' for a command with no description
 */
export function stepText(entry: Activity): { tool: Tool; title: string; lines: string[] } {
  const { tool, arg } = toolOf(entry);
  if (tool === 'Bash') {
    const { title, command } = commandOf(entry.text);
    return { tool, title, lines: command.split('\n') };
  }
  if (tool === 'factory') return { tool, title: arg.split('\n')[0], lines: `$ ${arg}`.split('\n') };
  if (tool === 'other') return { tool, title: arg.split('\n')[0], lines: arg.split('\n') };
  return { tool, title: arg, lines: arg.split('\n') };
}

/**
 * The step a run runs now, as an activity line: its last line when that is the step, else one made from the step.
 *
 * @param {Run} run
 * @returns {Activity | null} null when the run has no step or has ended
 */
export function runningEntry(run: Run): Activity | null {
  const step = run.steps.at(-1);
  if (run.status !== 'running' || !run.step || !step) return null;
  const last = run.activity.at(-1);
  if (last?.text === run.step) return last;
  return { session: step.kind === 'factory' ? 'factory' : (run.session ?? step.name), text: run.step, at: run.lastStepAt ?? step.at };
}

/**
 * Whether two activity lines are the same step. The cockpit sends new copies with each state, so this compares values.
 *
 * @param {Activity} a
 * @param {Activity | null} b
 * @returns {boolean}
 */
export function sameStep(a: Activity, b: Activity | null): boolean {
  return b !== null && a.at === b.at && a.session === b.session && a.text === b.text;
}
