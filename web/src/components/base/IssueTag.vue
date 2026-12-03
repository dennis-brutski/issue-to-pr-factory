<!-- prototype: tagH -->
<script setup lang="ts">
withDefaults(defineProps<{ issue: number; big?: boolean }>(), { big: false });
</script>

<template>
  <span :class="['tag', `t${(issue % 6) + 1}`, big && 'big']"><slot>#{{ issue }}</slot></span>
</template>

<style scoped>
.tag{font-family:var(--f-mono);font-size:var(--t-sm);font-weight:600;padding:.05rem .4rem;border-radius:var(--r-sm);background:color-mix(in srgb,currentColor 13%,transparent);white-space:nowrap}
.tag.big{font-size:var(--t-lg)}
.t1{color:var(--t1)}.t2{color:var(--t2)}.t3{color:var(--t3)}.t4{color:var(--t4)}.t5{color:var(--t5)}.t6{color:var(--t6)}
</style>
