<script setup lang="ts">
import AppIcon from '../components/base/AppIcon.vue';
import BaseCard from '../components/base/BaseCard.vue';
</script>

<template>
  <div class="ended">
    <BaseCard
      as="div"
      class="box"
    >
      <div class="badge">
        <AppIcon name="factory" />
      </div>
      <h1>The factory has stopped.</h1>
      <p class="dim">
        You can close this tab. The next factory run prints a new link in the terminal: open that one.
      </p>
    </BaseCard>
  </div>
</template>

<style scoped>
.ended{height:100vh;display:grid;place-items:center;padding:1rem}
.box{width:100%;max-width:30rem;padding:2rem 1.75rem;display:flex;flex-direction:column;gap:1rem;border-radius:1rem}
.badge{width:2.75rem;height:2.75rem;border-radius:.75rem;display:grid;place-items:center;border:1px solid var(--line-2);color:var(--text-3);font-size:1.3rem}
h1{margin:0;font-size:1.375rem;font-weight:600;line-height:1.3}
p{margin:0}
</style>
