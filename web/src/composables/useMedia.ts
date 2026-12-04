import { getCurrentScope, onScopeDispose, type Ref, readonly, ref } from 'vue';

/**
 * Whether the window matches a media query, like `(min-width: 3200px)`.
 * Follows the window as it changes, until the calling component unmounts.
 * @param query a CSS media query
 * @returns true while it matches, read-only
 */
export function useMedia(query: string): Readonly<Ref<boolean>> {
  const media = matchMedia(query);
  const matches = ref(media.matches);
  const update = () => { matches.value = media.matches; };
  media.addEventListener('change', update);
  if (getCurrentScope()) onScopeDispose(() => media.removeEventListener('change', update));
  return readonly(matches);
}
