<!-- prototype: the .conf part of inboxCardH -->
<script setup lang="ts">
defineProps<{ confidence: number; needs: number }>();
</script>

<template>
  <div class="row">
    <div
      class="conf"
      role="meter"
      aria-label="Gate confidence"
      :aria-valuenow="confidence"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <span :style="{ width: `${confidence}%` }" /><i :style="{ left: `${needs}%` }" />
    </div>
    <span class="t">confidence <b class="mono got">{{ confidence }}</b> of 100, needs <b class="mono">{{ needs }}</b></span>
  </div>
</template>

<style scoped>
.row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.4rem 1rem;align-items:center}
.conf{position:relative;height:.5rem;border-radius:9px;background:var(--line-2)}
.conf>span{position:absolute;left:0;top:0;bottom:0;border-radius:9px;background:var(--wait)}
.conf>i{position:absolute;top:-.3rem;bottom:-.3rem;width:2px;background:var(--text)}
.t{font-size:var(--t-sm)}
.got{color:var(--wait)}
</style>
