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
