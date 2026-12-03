// What the inbox shows, in order: one list of the three kinds, and the filters over it.
import type { Inbox, Ready, Setup, Stopped } from '../types';

export type Item = { kind: 'stopped'; item: Stopped } | { kind: 'setup'; item: Setup } | { kind: 'ready'; item: Ready };
export type Filter = 'all' | Item['kind'];

// A stop's time, newest first; a hand-set label has none and goes after the stops that do.
const time = (i: Item): number => (i.kind !== 'ready' && i.item.at !== null ? Date.parse(i.item.at) : -Infinity);

/**
 * The inbox as one list: stops newest first (a setup stop once, as setup), then the issues ready to approve in the
 * server's order.
 * @param inbox the server's inbox; null before it first loaded
 * @returns the items
 */
export function itemsOf(inbox: Inbox | null): Item[] {
  if (!inbox) return [];
  const setup = new Set(inbox.setup.map((s) => s.number));
  const stops: Item[] = [
    ...inbox.setup.map((item) => ({ kind: 'setup', item }) as const),
    ...inbox.stopped.filter((s) => !setup.has(s.number)).map((item) => ({ kind: 'stopped', item }) as const),
  ];
  // A stable sort: items with the same time keep the server's order.
  stops.sort((a, b) => time(b) - time(a) || 0);
  return [...stops, ...inbox.ready.map((item) => ({ kind: 'ready', item }) as const)];
}

/**
 * The items a filter keeps.
 * @param items the inbox's items
 * @param filter `all`, or one kind
 * @returns the items of that kind
 */
export function shown(items: Item[], filter: Filter): Item[] {
  return filter === 'all' ? items : items.filter((i) => i.kind === filter);
}
