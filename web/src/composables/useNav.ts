import { computed, type ComputedRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { IconName } from '../components/base/icons';

export type NavLink = { to: string; label: string; icon: IconName; current: boolean };

/**
 * The navigation's links: every route with `meta.nav`, in the router's order. A link is current on its own route,
 * and on a route whose `meta.navAs` names it.
 * @returns the links, following the current route
 */
export function useNav(): ComputedRef<NavLink[]> {
  const router = useRouter();
  const route = useRoute();
  return computed(() => {
    const here = route.meta.navAs ?? route.name;
    return router.options.routes.flatMap((r) => (r.meta?.nav
      ? [{ to: r.path, label: r.meta.nav.label, icon: r.meta.nav.icon, current: r.name !== undefined && r.name === here }]
      : []));
  });
}
