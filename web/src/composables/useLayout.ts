import { getCurrentScope, onScopeDispose, type Ref, readonly, ref } from 'vue';

export type Layout = 'phone' | 'desk' | 'wide';

/**
 * The page's frame for the window's width: under 640 pixels a phone, from 2000 a wide screen, a desk between.
 * Follows the window as it changes, until the calling component unmounts.
 * @returns the layout, read-only
 */
export function useLayout(): Readonly<Ref<Layout>> {
  const phone = matchMedia('(max-width: 639.98px)');
  const wide = matchMedia('(min-width: 2000px)');
  const read = (): Layout => (phone.matches ? 'phone' : wide.matches ? 'wide' : 'desk');
  const layout = ref(read());
  const update = () => { layout.value = read(); };
  phone.addEventListener('change', update);
  wide.addEventListener('change', update);
  if (getCurrentScope()) {
    onScopeDispose(() => {
      phone.removeEventListener('change', update);
      wide.removeEventListener('change', update);
    });
  }
  return readonly(layout);
}
