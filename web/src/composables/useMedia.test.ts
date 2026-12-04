import { mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { useMedia } from './useMedia';

// A matchMedia whose one answer the test sets, and that tells its listeners when it changes.
function fakeMatch(matches: boolean) {
  let listeners: (() => void)[] = [];
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    get matches() { return matches; },
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => { listeners = listeners.filter((l) => l !== fn); },
  }));
  return {
    set(m: boolean) {
      matches = m;
      for (const fn of listeners) fn();
    },
    listening: () => listeners.length,
  };
}

const Shows = defineComponent({
  setup() {
    const big = useMedia('(min-width: 3200px)');
    return () => h('span', String(big.value));
  },
});

afterEach(() => vi.unstubAllGlobals());

test('useMedia follows the query, and stops listening on unmount', async () => {
  const media = fakeMatch(false);
  const shown = mount(Shows);
  expect(shown.text()).toBe('false');
  media.set(true);
  await nextTick();
  expect(shown.text()).toBe('true');
  shown.unmount();
  expect(media.listening()).toBe(0);
});
