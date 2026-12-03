import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useToasts } from '../../composables/useToasts';
import AppToasts from './AppToasts.vue';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
});

test('shows each toast, and lets it go after 4.2 seconds', async () => {
  const box = mount(AppToasts);
  useToasts().toast({ text: '#12 stopped', icon: 'pause', tone: 'wait' });
  await box.vm.$nextTick();
  expect(box.find('.toasts').attributes('role')).toBe('status');
  expect(box.findAll('.toast').map((t) => t.text())).toEqual(['#12 stopped']);
  vi.advanceTimersByTime(4200);
  await box.vm.$nextTick();
  expect(box.findAll('.toast')).toHaveLength(0);
});
