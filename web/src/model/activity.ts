// The tool of an activity line, from the icon the factory puts in front of it (lib/agent.mjs).
import type { Activity } from '../types';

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
