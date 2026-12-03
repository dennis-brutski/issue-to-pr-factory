<!-- prototype: c401H -->
<script setup lang="ts">
import AppIcon from '../components/base/AppIcon.vue';
import BaseCard from '../components/base/BaseCard.vue';
import { useLayout } from '../composables/useLayout';

const layout = useLayout();
const link = `${location.origin}/?t=…`;
</script>

<template>
  <div class="c401">
    <BaseCard
      as="div"
      class="box"
    >
      <div class="badge">
        <AppIcon name="lock" />
      </div>
      <template v-if="layout === 'phone'">
        <h1>Scan the QR code under Settings → Access on your computer, or open the home-network link the terminal printed.</h1>
        <p class="dim">
          Either way you are logged in without typing the token.
        </p>
        <div class="term">
          <span class="faint">cockpit (home network):</span> {{ link }}
        </div>
      </template>
      <template v-else>
        <h1>Open the link the factory printed in the terminal.</h1>
        <p class="dim">
          It carries a login token. This page never asks for a password.
        </p>
        <div class="term">
          <span class="faint">cockpit:</span> {{ link }}
        </div>
      </template>
    </BaseCard>
  </div>
</template>

<style scoped>
.c401{height:100vh;display:grid;place-items:center;padding:1rem}
.box{width:100%;max-width:30rem;padding:2rem 1.75rem;display:flex;flex-direction:column;gap:1rem;border-radius:1rem}
.badge{width:2.75rem;height:2.75rem;border-radius:.75rem;display:grid;place-items:center;border:1px solid var(--line-2);color:var(--run);font-size:1.3rem}
h1{margin:0;font-size:1.375rem;font-weight:600;line-height:1.3}
p{margin:0}
.term{font-family:var(--f-mono);font-size:var(--t-sm);padding:.75rem .9rem;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line);color:var(--text-2);overflow-x:auto;white-space:nowrap}
</style>
