// Which items are this factory's: several factories may share one repo. Pure: no I/O.
// Routing only: who assigned an issue does not matter, since nothing runs without an approver's label.
import { botOf, isBot } from './accounts.mjs';
/** @import { Who } from './accounts.mjs' */

/**
 * Whether an item is this factory's: an issue assigned to its bot (among others, maybe), or a pull request its bot opened.
 * @param {{ kind: string, author?: string, assignees?: string[] }} item
 * @param {Who} who
 * @returns {boolean} false for an issue without assignees
 */
export const isOwn = (item, who) =>
  item.kind === 'pr' ? isBot(item.author ?? '', who) : (item.assignees ?? []).some((a) => isBot(a, who));

/**
 * Why the factory leaves an item alone because it is not its own.
 * @param {{ kind: string, author?: string, assignees?: string[] }} item
 * @param {Who} who
 * @returns {{ action: 'skip', reason: string } | null} null when the item is the factory's own
 */
export function notOwn(item, who) {
  if (isOwn(item, who)) return null;
  return { action: 'skip', reason: `${item.kind === 'pr' ? 'not opened by' : 'not assigned to'} ${botOf(who)}` };
}
