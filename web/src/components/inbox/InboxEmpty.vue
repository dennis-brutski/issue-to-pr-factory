<!-- prototype: inboxEmptyH -->
<script setup lang="ts">
import AppIcon from '../base/AppIcon.vue';
import BaseCard from '../base/BaseCard.vue';
</script>

<template>
  <BaseCard class="empty">
    <div class="em-i">
      <AppIcon name="check" />
    </div>
    <b>Nothing waits for you.</b>
    <span class="dim sub">The inbox fills when a run stops or an issue is ready.</span>
  </BaseCard>
</template>

<style scoped>
.empty{padding:2.5rem 1.5rem;display:flex;flex-direction:column;align-items:center;gap:.6rem;text-align:center}
.em-i{width:3rem;height:3rem;border-radius:50%;display:grid;place-items:center;border:1px solid var(--line-2);color:var(--done);font-size:1.3rem}
.sub{font-size:var(--t-sm)}
</style>
