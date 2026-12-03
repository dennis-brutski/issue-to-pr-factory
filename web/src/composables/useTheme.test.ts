import { afterEach, expect, test } from 'vitest';
import { useTheme } from './useTheme';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test("setTheme('dark') sets data-theme and stores it", () => {
  const { theme, setTheme } = useTheme();
  setTheme('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(localStorage.getItem('cockpit-theme')).toBe('dark');
  expect(theme.value).toBe('dark');
});

test("setTheme('system') removes the attribute", () => {
  const { theme, setTheme } = useTheme();
  setTheme('light');
  setTheme('system');
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  expect(localStorage.getItem('cockpit-theme')).toBe('system');
  expect(theme.value).toBe('system');
});

test('a stored theme is read and applied', () => {
  localStorage.setItem('cockpit-theme', 'light');
  expect(useTheme().theme.value).toBe('light');
  expect(document.documentElement.dataset.theme).toBe('light');
});

test('a stored "blue" reads as system', () => {
  localStorage.setItem('cockpit-theme', 'blue');
  expect(useTheme().theme.value).toBe('system');
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});
