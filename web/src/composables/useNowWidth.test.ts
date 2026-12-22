import { afterEach, expect, test } from 'vitest';
import { useNowWidth } from './useNowWidth';

afterEach(() => {
  localStorage.clear();
});

test('setWidth sets the width for every user and stores it', () => {
  const { width } = useNowWidth();
  useNowWidth().setWidth(512);
  expect(width.value).toBe(512);
  expect(localStorage.getItem('cockpit-now-width')).toBe('512');
});

test('a stored width is read', () => {
  localStorage.setItem('cockpit-now-width', '640');
  expect(useNowWidth().width.value).toBe(640);
});

test('resetWidth forgets the width', () => {
  const { width, setWidth, resetWidth } = useNowWidth();
  setWidth(512);
  resetWidth();
  expect(width.value).toBe(null);
  expect(localStorage.getItem('cockpit-now-width')).toBe(null);
});

test.each(['', 'wide', '512px', '-5', '0', 'NaN', 'Infinity'])('a stored "%s" reads as no width', (value) => {
  localStorage.setItem('cockpit-now-width', value);
  expect(useNowWidth().width.value).toBe(null);
});
