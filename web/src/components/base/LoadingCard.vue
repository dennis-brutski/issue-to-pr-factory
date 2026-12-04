<!-- not in the prototype: a page waits for its data (its look and animation come later) -->
<script setup lang="ts">
import BaseCard from './BaseCard.vue';
</script>

<template>
  <BaseCard
    class="loading"
    role="status"
    aria-busy="true"
  >
    <slot>Loading…</slot>
  </BaseCard>
</template>

<style scoped>
.loading{padding:2.5rem 1.5rem;text-align:center;color:var(--text-2)}
</style>
