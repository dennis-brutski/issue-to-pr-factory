<!-- prototype: liveConnectingH (Live before the factory first answers) -->
<script lang="ts">
// When the page opened, so began to connect.
const OPENED = Date.now();
</script>

<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseCard from '../base/BaseCard.vue';

// `since`: when the page began to connect (null: when it opened). `phone`: two ghost columns, not four.
const props = withDefaults(defineProps<{ since?: number | null; phone?: boolean }>(), { since: null, phone: false });

const pad = (n: number) => String(n).padStart(2, '0');
const at = computed(() => { const d = new Date(props.since ?? OPENED); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; });
const ghosts = computed(() => (props.phone ? 2 : 4));
</script>

<template>
  <BaseCard
    aria-label="Live"
    aria-busy="true"
  >
    <div
      class="conn"
      role="status"
    >
      <div
        class="beacon"
        aria-hidden="true"
      >
        <AppIcon name="factory" />
      </div>
      <b class="big">Connecting to the factory…</b>
      <span class="dim">Live state shows here as soon as the factory answers.</span>
      <span class="mono faint xs">since {{ at }} · retrying</span>
    </div>
    <div
      class="ghosts"
      aria-hidden="true"
    >
      <div
        v-for="i in ghosts"
        :key="i"
        class="ghost"
      >
        <span /><span
          v-if="i % 2"
          class="soft"
        />
      </div>
    </div>
  </BaseCard>
</template>

<style scoped>
.conn{padding:3.5rem 1.5rem 1rem;display:flex;flex-direction:column;align-items:center;gap:.6rem;text-align:center}
.big{font-size:var(--t-lg)}
.xs{font-size:var(--t-xs)}
.beacon{position:relative;width:3.5rem;height:3.5rem;display:grid;place-items:center;border-radius:var(--r-lg);background:var(--run-bg);color:var(--run);font-size:1.5rem;margin-bottom:.6rem}
.beacon::after{content:"";position:absolute;inset:0;border-radius:inherit;border:1.5px solid var(--run);animation:halo var(--d-pulse) ease-out infinite}
@keyframes halo{from{transform:scale(1);opacity:.6}to{transform:scale(1.9);opacity:0}}
.ghosts{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:.75rem;padding:1.5rem}
.ghost{border:1px dashed var(--line-2);border-radius:var(--r-md);padding:.75rem;display:flex;flex-direction:column;gap:.5rem}
.ghost span{height:2.5rem;border-radius:var(--r-sm);background:var(--surface-2)}
.ghost .soft{opacity:.6}
</style>
