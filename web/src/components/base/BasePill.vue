<!-- prototype: .pill -->
<script setup lang="ts">
defineProps<{ tone: 'run' | 'done' | 'wait' | 'fail' | 'draft' | 'idle' }>();
</script>

<template>
  <span :class="['pill', `p-${tone}`]"><slot /></span>
</template>

<style scoped>
.pill{display:inline-flex;align-items:center;gap:.35rem;font-size:var(--t-xs);font-weight:600;padding:.12rem .5rem;border-radius:999px;border:1px solid transparent;white-space:nowrap}
.p-run{color:var(--run);background:var(--run-bg);border-color:color-mix(in srgb,var(--run) 35%,transparent)}
.p-done{color:var(--done);background:var(--done-bg)}.p-wait{color:var(--wait);background:var(--wait-bg)}.p-fail{color:var(--fail);background:var(--fail-bg)}.p-draft{color:var(--wait);border-color:var(--wait)}.p-idle{color:var(--text-3);border-color:var(--line-2)}
</style>
