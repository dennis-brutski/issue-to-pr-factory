import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useToasts } from './useToasts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
});

test('a toast shows until 4.2 seconds have passed', () => {
  const { toasts, toast } = useToasts();
  toast({ text: '#12 has no session running', icon: 'warn', tone: 'wait' });
  expect(toasts.value.map((t) => t.text)).toEqual(['#12 has no session running']);
  vi.advanceTimersByTime(4199);
  expect(toasts.value).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(toasts.value).toHaveLength(0);
});

test('every caller shares the same toasts', () => {
  useToasts().toast({ text: 'a' });
  useToasts().toast({ text: 'b' });
  expect(useToasts().toasts.value.map((t) => t.text)).toEqual(['a', 'b']);
});
