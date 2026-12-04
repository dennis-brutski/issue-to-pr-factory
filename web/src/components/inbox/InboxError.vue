<!-- not in the prototype: the inbox could not be read and none was read before -->
<script setup lang="ts">
import BaseCard from '../base/BaseCard.vue';

defineProps<{ error: string }>();
</script>

<template>
  <BaseCard
    class="empty"
    role="alert"
  >
    <b>The inbox could not be read.</b>
    <span class="dim sub">{{ error }}</span>
  </BaseCard>
</template>

<style scoped>
.empty{padding:2.5rem 1.5rem;display:flex;flex-direction:column;align-items:center;gap:.6rem;text-align:center}
.sub{font-size:var(--t-sm)}
</style>
