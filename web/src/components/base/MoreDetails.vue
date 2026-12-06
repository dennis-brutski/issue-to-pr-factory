<script setup lang="ts">
import AppIcon from './AppIcon.vue';

// A closed fold: the summary line with its chevron, and the body in the log box once opened.
withDefaults(defineProps<{ label?: string }>(), { label: 'Details' });
</script>

<template>
  <details class="more">
    <summary><AppIcon name="chevR" />{{ label }}</summary>
    <div class="log">
      <slot />
    </div>
  </details>
</template>

<style scoped>
summary{cursor:pointer;font-size:var(--t-sm);color:var(--text-2);display:inline-flex;align-items:center;gap:.35rem;list-style:none}
summary::-webkit-details-marker{display:none}
details[open] summary .ico{transform:rotate(90deg)}
.log{margin:.5rem 0 0;padding:.6rem .75rem;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line);font-size:var(--t-sm);color:var(--text-2);line-height:1.6}
</style>
