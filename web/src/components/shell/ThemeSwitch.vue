<!-- prototype: themeBtn, .seg -->
<script setup lang="ts">
import AppIcon from '../base/AppIcon.vue';
import type { IconName } from '../base/icons';
import { type Theme, useTheme } from '../../composables/useTheme';

const { theme, setTheme } = useTheme();
const choices: { value: Theme; icon: IconName; label: string }[] = [
  { value: 'system', icon: 'monitor', label: 'System' },
  { value: 'light', icon: 'sun', label: 'Light' },
  { value: 'dark', icon: 'moon', label: 'Dark' },
];
</script>

<template>
  <div
    class="seg"
    role="group"
    aria-label="Theme"
  >
    <button
      v-for="c in choices"
      :key="c.value"
      type="button"
      :aria-pressed="theme === c.value"
      :aria-label="`${c.label} theme`"
      :title="`${c.label} theme`"
      @click="setTheme(c.value)"
    >
      <AppIcon :name="c.icon" /><template v-if="c.value === 'system'">
        System
      </template>
    </button>
  </div>
</template>

<style scoped>
.seg{display:inline-flex;border:1px solid var(--line-2);border-radius:var(--r-md);padding:2px;gap:2px}
.seg button{font-size:var(--t-xs);display:inline-flex;align-items:center;gap:.3rem;padding:.12rem .5rem;border:0;border-radius:.3rem;background:transparent;color:var(--text-2);cursor:pointer}
.seg button[aria-pressed=true]{background:var(--surface-3);color:var(--text)}
</style>
