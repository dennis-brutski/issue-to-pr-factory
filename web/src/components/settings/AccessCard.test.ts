import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { access } from '../../api';
import AppToasts from '../shell/AppToasts.vue';
import AccessCard from './AccessCard.vue';

vi.mock('../../api', () => ({ access: vi.fn() }));

let page: VueWrapper | undefined;

/** The card with the page's toasts beside it. */
async function mountCard() {
  const Page = defineComponent(() => () => h('div', [h(AccessCard), h(AppToasts)]));
  page = mount(Page);
  await flushPromises();
  return page;
}

/** A navigator with this clipboard, or none. */
function clipboard(c: { writeText: (t: string) => Promise<void> } | undefined) {
  vi.stubGlobal('navigator', { ...navigator, clipboard: c });
}

beforeEach(() => {
  vi.useFakeTimers();
  setActivePinia(createPinia());
  vi.mocked(access).mockResolvedValue({
    ok: true,
    answer: { local: 'http://127.0.0.1:7777', home: null, homeLink: null, fingerprint: '' },
  } as Awaited<ReturnType<typeof access>>);
});

afterEach(() => {
  page?.unmount();
  page = undefined;
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('Copy says Copied once the link is on the clipboard', async () => {
  clipboard({ writeText: async () => {} });
  const page = await mountCard();
  await page.find('.link button').trigger('click');
  await flushPromises();
  expect(page.find('.link button').text()).toBe('Copied');
  expect(page.find('.toasts').text()).toBe('');
});

test('without a clipboard, Copy does not say Copied and a toast says copying failed', async () => {
  clipboard(undefined);
  const page = await mountCard();
  await page.find('.link button').trigger('click');
  await flushPromises();
  expect(page.find('.link button').text()).toBe('Copy');
  expect(page.find('.toasts').text()).toContain('Copying failed');
});

test('when the browser refuses the write, Copy does not say Copied and a toast says copying failed', async () => {
  clipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
  const page = await mountCard();
  await page.find('.link button').trigger('click');
  await flushPromises();
  expect(page.find('.link button').text()).toBe('Copy');
  expect(page.find('.toasts').text()).toContain('Copying failed');
});

test('the card uses the addresses already read instead of reading them again', async () => {
  (await mountCard()).unmount();
  await mountCard();
  expect(vi.mocked(access)).toHaveBeenCalledTimes(1);
});
