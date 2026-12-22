import { type Ref, ref } from 'vue';

const KEY = 'cockpit-now-width';
const width = ref<number | null>(null);

function stored(): number | null {
  const value = Number(localStorage.getItem(KEY));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * The width the owner gave the Now panel on Live, in pixels, shared by every run: the stored one (`cockpit-now-width`).
 * It can be wider than the window has room for; the panel's own style keeps it within its limits.
 * @returns the width, null for the normal one (none stored, or a broken value); `setWidth`, which also stores it; `resetWidth`, which also forgets it
 */
export function useNowWidth(): { width: Ref<number | null>; setWidth(px: number): void; resetWidth(): void } {
  width.value = stored();
  return {
    width,
    setWidth(px: number) {
      localStorage.setItem(KEY, String(px));
      width.value = px;
    },
    resetWidth() {
      localStorage.removeItem(KEY);
      width.value = null;
    },
  };
}
