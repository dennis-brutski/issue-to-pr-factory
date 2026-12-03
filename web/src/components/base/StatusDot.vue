<!-- prototype: .dot, .live -->
<script setup lang="ts">
withDefaults(defineProps<{ tone?: 'run' | 'done' | 'wait' | 'fail' | 'idle'; live?: boolean }>(), { tone: 'idle', live: false });
</script>

<template>
  <span
    :class="live ? 'live' : ['dot', tone !== 'idle' && tone]"
    aria-hidden="true"
  ><slot /></span>
</template>

<style scoped>
.dot{width:.5rem;height:.5rem;border-radius:50%;background:var(--idle);flex:none;display:inline-block}
.dot.run{background:var(--run);animation:pulse var(--d-pulse) ease-in-out infinite}.dot.done{background:var(--done)}.dot.wait{background:var(--wait)}.dot.fail{background:var(--fail)}
.live{width:.6rem;height:.6rem;border-radius:50%;background:var(--run);animation:pulse var(--d-pulse) ease-in-out infinite;display:inline-block;flex:none}
</style>
