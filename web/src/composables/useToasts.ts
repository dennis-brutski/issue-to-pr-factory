import { type Ref, readonly, ref } from 'vue';
import type { IconName } from '../components/base/icons';

export type Toast = { id: number; text: string; icon?: IconName; tone?: 'run' | 'done' | 'wait' | 'fail' };

/** How long a toast shows, in milliseconds (prototype: toast). */
const SHOWN = 4200;

const toasts = ref<Toast[]>([]);
let next = 0;

/**
 * The page's short messages, shared by every caller. `AppToasts` shows them.
 * @returns the messages showing now, read-only, and `toast()`, which shows one for 4.2 seconds
 */
export function useToasts(): { toasts: Readonly<Ref<readonly Toast[]>>; toast: (t: Omit<Toast, 'id'>) => void } {
  function toast(t: Omit<Toast, 'id'>) {
    const id = next++;
    toasts.value = [...toasts.value, { ...t, id }];
    setTimeout(() => { toasts.value = toasts.value.filter((x) => x.id !== id); }, SHOWN);
  }
  return { toasts: readonly(toasts), toast };
}
