import { type Ref, ref } from 'vue';

export type Theme = 'system' | 'light' | 'dark';

const KEY = 'cockpit-theme';
const theme = ref<Theme>('system');

function stored(): Theme {
  const value = localStorage.getItem(KEY);
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

function apply(t: Theme) {
  theme.value = t;
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

/**
 * The page's theme, shared by every component: the stored one (`cockpit-theme`), `system` when none or unknown.
 * Applies it to `<html>` as `data-theme`; `system` removes the attribute.
 * @returns the theme, and `setTheme`, which also stores it
 */
export function useTheme(): { theme: Ref<Theme>; setTheme(t: Theme): void } {
  apply(stored());
  return {
    theme,
    setTheme(t: Theme) {
      localStorage.setItem(KEY, t);
      apply(t);
    },
  };
}
