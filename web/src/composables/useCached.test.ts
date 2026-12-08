import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, type Pinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { useCached } from './useCached';

type Told = { ok: true; answer: string } | { ok: false; status: number; error: string };

let pinia: Pinia;
let replies: ((t: Told) => void)[];
let asked: { key: string; fresh: boolean }[];

/** A read that waits until the test answers it with `replies[i]`. */
const reader = (key: string) => (fresh: boolean) => {
  asked.push({ key, fresh });
  return new Promise<Told>((resolve) => replies.push(resolve));
};

function show(key: string | (() => string) = 'a') {
  let cached!: ReturnType<typeof useCached<string>>;
  const Shows = defineComponent({
    setup() {
      cached = useCached<string>(key, (fresh) => reader(typeof key === 'string' ? key : key())(fresh));
      return () => h('span', `${cached.data.value ?? '-'}|${cached.error.value ?? ''}|${cached.loading.value}`);
    },
  });
  const shown = mount(Shows, { global: { plugins: [pinia] } });
  return { shown, cached };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(10_000);
  pinia = createPinia();
  setActivePinia(pinia);
  replies = [];
  asked = [];
});
afterEach(() => vi.useRealTimers());

test('the first visit reads, and keeps the answer with the time it came', async () => {
  const { shown, cached } = show();
  expect(shown.text()).toBe('-||true');
  expect(asked).toEqual([{ key: 'a', fresh: false }]);
  vi.setSystemTime(12_000);
  replies[0]({ ok: true, answer: 'one' });
  await flushPromises();
  expect(shown.text()).toBe('one||false');
  expect(cached.at.value).toBe(12_000);
});

test('kept data shows at once on the next visit, while a read checks it', async () => {
  const first = show();
  replies[0]({ ok: true, answer: 'one' });
  await flushPromises();
  first.shown.unmount();
  const again = show();
  expect(again.shown.text()).toBe('one||true');
  expect(asked).toHaveLength(2);
  replies[1]({ ok: true, answer: 'two' });
  await flushPromises();
  expect(again.shown.text()).toBe('two||false');
});

test('a failed read keeps the data and sets the error', async () => {
  const { shown, cached } = show();
  replies[0]({ ok: true, answer: 'one' });
  await flushPromises();
  void cached.reload();
  replies[1]({ ok: false, status: 502, error: 'gh failed' });
  await flushPromises();
  expect(shown.text()).toBe('one|gh failed|false');
  expect(cached.status.value).toBe(502);
  expect(cached.at.value).toBe(10_000);
});

test('a good read after a failed one clears the error', async () => {
  const { shown, cached } = show();
  replies[0]({ ok: false, status: 502, error: 'gh failed' });
  await flushPromises();
  void cached.reload();
  replies[1]({ ok: true, answer: 'one' });
  await flushPromises();
  expect(shown.text()).toBe('one||false');
  expect(cached.status.value).toBeNull();
});

test('reload reads fresh', async () => {
  const { cached } = show();
  void cached.reload();
  expect(asked).toEqual([{ key: 'a', fresh: false }, { key: 'a', fresh: true }]);
});

test('only the answer of the last read of a key counts', async () => {
  const { shown, cached } = show();
  void cached.reload();
  replies[1]({ ok: true, answer: 'new' });
  await flushPromises();
  replies[0]({ ok: true, answer: 'old' });
  await flushPromises();
  expect(shown.text()).toBe('new||false');
});

test('another key shows its own data, and reads it', async () => {
  const key = ref('a');
  const { shown } = show(() => key.value);
  replies[0]({ ok: true, answer: 'one' });
  await flushPromises();
  key.value = 'b';
  await flushPromises();
  expect(shown.text()).toBe('-||true');
  expect(asked.map((a) => a.key)).toEqual(['a', 'b']);
  replies[1]({ ok: true, answer: 'bee' });
  await flushPromises();
  expect(shown.text()).toBe('bee||false');
});

test('a null key reads nothing and shows no data, until it has a key', async () => {
  const key = ref<string | null>(null);
  let cached!: ReturnType<typeof useCached<string>>;
  mount(defineComponent({
    setup() {
      cached = useCached<string>(() => key.value, reader('a'));
      return () => h('span');
    },
  }), { global: { plugins: [pinia] } });
  expect(asked).toEqual([]);
  expect(cached.data.value).toBeNull();
  expect(cached.loading.value).toBe(false);
  key.value = 'a';
  await flushPromises();
  expect(asked).toEqual([{ key: 'a', fresh: false }]);
});

test('every reads the key again that often, not fresh, while it has a key and the component lives', async () => {
  vi.useFakeTimers();
  const key = ref<string | null>('a');
  const shown = mount(defineComponent({
    setup() {
      useCached<string>(() => key.value, reader('a'), { every: 60_000 });
      return () => h('span');
    },
  }), { global: { plugins: [pinia] } });
  vi.advanceTimersByTime(60_000);
  expect(asked).toEqual([{ key: 'a', fresh: false }, { key: 'a', fresh: false }]);
  key.value = null;
  await flushPromises();
  vi.advanceTimersByTime(120_000);
  expect(asked).toHaveLength(2);
  key.value = 'a';
  await flushPromises();
  expect(asked).toHaveLength(3);
  shown.unmount();
  vi.advanceTimersByTime(120_000);
  expect(asked).toHaveLength(3);
});
