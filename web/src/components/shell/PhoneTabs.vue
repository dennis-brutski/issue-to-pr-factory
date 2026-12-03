<!-- prototype: tabsH -->
<script setup lang="ts">
import AppIcon from '../base/AppIcon.vue';
import { useNav } from '../../composables/useNav';

const links = useNav();
</script>

<template>
  <nav
    class="tabs"
    aria-label="Pages"
  >
    <RouterLink
      v-for="link in links"
      :key="link.to"
      :to="link.to"
      :aria-current="link.current ? 'page' : undefined"
    >
      <AppIcon :name="link.icon" />{{ link.label }}
    </RouterLink>
  </nav>
</template>

<style scoped>
/* One column per link: five once every screen is in, as in the prototype. */
.tabs{flex:none;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;border-top:1px solid var(--line);background:var(--bg-2);padding:.3rem .25rem calc(.4rem + env(safe-area-inset-bottom))}
.tabs a{display:flex;flex-direction:column;align-items:center;gap:.2rem;min-height:2.95rem;justify-content:center;font-size:.6875rem;color:var(--text-3);text-decoration:none;font-weight:500;position:relative}
.tabs a .ico{font-size:1.3rem}.tabs a[aria-current=page]{color:var(--run)}
</style>
