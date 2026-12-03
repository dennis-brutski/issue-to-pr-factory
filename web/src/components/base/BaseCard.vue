<!-- prototype: .card -->
<script setup lang="ts">
withDefaults(defineProps<{ as?: string }>(), { as: 'section' });
</script>

<template>
  <component
    :is="as"
    class="card"
  >
    <slot />
  </component>
</template>

<style scoped>
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);box-shadow:var(--shadow)}
</style>
