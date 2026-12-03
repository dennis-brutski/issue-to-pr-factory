<!-- prototype: toast, .toasts -->
<script setup lang="ts">
import AppIcon from '../base/AppIcon.vue';
import { useToasts } from '../../composables/useToasts';

const { toasts } = useToasts();
</script>

<template>
  <div
    class="toasts"
    role="status"
    aria-live="polite"
  >
    <div
      v-for="t in toasts"
      :key="t.id"
      class="toast"
    >
      <AppIcon
        v-if="t.icon"
        :name="t.icon"
        :class="t.tone && `tone-${t.tone}`"
      />{{ t.text }}
    </div>
  </div>
</template>

<style scoped>
.toasts{position:fixed;right:1rem;bottom:1rem;display:flex;flex-direction:column;gap:.5rem;z-index:50;max-width:calc(100vw - 2rem)}
.toast{padding:.65rem .9rem;border-radius:var(--r-md);background:var(--surface-3);border:1px solid var(--line-2);box-shadow:var(--pop);font-size:var(--t-sm);display:flex;gap:.5rem;align-items:center;animation:slidein var(--d-med) ease-out both}
:global(.phone) .toasts{bottom:5rem;left:1rem;right:1rem}
.tone-run{color:var(--run)}.tone-done{color:var(--done)}.tone-wait{color:var(--wait)}.tone-fail{color:var(--fail)}
</style>
