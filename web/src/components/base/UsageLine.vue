<script setup lang="ts">
// What a session used, or what the logs count of a factory step (model/history timelineOf `detail`).
defineProps<{ text: string }>();
</script>

<template>
  <div class="tm">
    {{ text }}
  </div>
</template>

<style scoped>
.tm{font-size:var(--t-xs);color:var(--text-3);font-family:var(--f-mono);margin-top:.15rem}
</style>
