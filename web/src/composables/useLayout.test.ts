import { mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { useLayout } from './useLayout';

// A matchMedia that answers from a width the test sets, and tells its listeners when it changes.
function fakeWidth(width: number) {
  const queries: { media: string; listeners: (() => void)[] }[] = [];
  const matches = (media: string) => {
    const max = /max-width:\s*([\d.]+)px/.exec(media);
    const min = /min-width:\s*([\d.]+)px/.exec(media);
    return (!max || width <= Number(max[1])) && (!min || width >= Number(min[1]));
  };
  vi.stubGlobal('matchMedia', (media: string) => {
    const query = { media, listeners: [] as (() => void)[] };
    queries.push(query);
    return {
      media,
      get matches() { return matches(media); },
      addEventListener: (_: string, fn: () => void) => query.listeners.push(fn),
      removeEventListener: (_: string, fn: () => void) => { query.listeners = query.listeners.filter((l) => l !== fn); },
    };
  });
  return {
    resize(w: number) {
      width = w;
      for (const q of queries) for (const fn of q.listeners) fn();
    },
  };
}

const Shows = defineComponent({
  setup() {
    const layout = useLayout();
    return () => h('span', layout.value);
  },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test.each([
  [390, 'phone'],
  [639, 'phone'],
  [640, 'desk'],
  [1440, 'desk'],
  [1999, 'desk'],
  [2000, 'wide'],
  [3840, 'wide'],
])('%i pixels wide is %s', (width, layout) => {
  fakeWidth(width);
  expect(mount(Shows).text()).toBe(layout);
});

test('the layout follows the window when it changes', async () => {
  const screen = fakeWidth(1440);
  const shows = mount(Shows);
  screen.resize(390);
  await nextTick();
  expect(shows.text()).toBe('phone');
  screen.resize(2560);
  await nextTick();
  expect(shows.text()).toBe('wide');
});
