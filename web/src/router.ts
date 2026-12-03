// The page's screens. A route with `meta.nav` shows in the rail's links and the phone's tabs.
import { createRouter, createWebHashHistory, type Router, type RouterHistory, type RouteRecordRaw } from 'vue-router';
import type { IconName } from './components/base/icons';
import LivePending from './views/LivePending.vue';

declare module 'vue-router' {
  interface RouteMeta {
    /** The route's link in the navigation. */
    nav?: { label: string; icon: IconName };
    /** The name of the route whose link this route marks as current, when it has no link of its own. */
    navAs?: string;
  }
}

export const routes: RouteRecordRaw[] = [
  { path: '/', redirect: '/live' },
  { path: '/live', name: 'live', component: LivePending, meta: { nav: { label: 'Live', icon: 'live' } } },
  { path: '/run/:issue', name: 'run', component: LivePending, meta: { navAs: 'live' } },
];

/**
 * The page's router.
 * @param history hash history by default; tests pass a memory history
 * @returns the router, not yet installed
 */
export function createAppRouter(history: RouterHistory = createWebHashHistory()): Router {
  return createRouter({ history, routes });
}
