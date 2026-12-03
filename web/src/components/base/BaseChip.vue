<!-- prototype: .chip -->
<script setup lang="ts">
withDefaults(defineProps<{ kind?: 'default' | 'factory' | 'running' }>(), { kind: 'default' });
</script>

<template>
  <span :class="['chip', kind === 'factory' && 'chip-fac', kind === 'running' && 'chip-run']"><slot /></span>
</template>

<style scoped>
.chip{font-family:var(--f-mono);font-size:var(--t-xs);padding:.08rem .45rem;border-radius:var(--r-sm);border:1px solid var(--line-2);color:var(--text-2);white-space:nowrap}
.chip-fac{border-style:dashed}.chip-run{color:var(--run);border-color:var(--run)}
</style>
