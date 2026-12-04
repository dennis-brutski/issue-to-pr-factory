<!-- prototype: liveWideH (Running only: the inbox column and the 30-day stats come with their pages) -->
<script setup lang="ts">
import { computed } from 'vue';
import LiveEmpty from '../components/live/LiveEmpty.vue';
import RunCard from '../components/live/RunCard.vue';
import { useCockpitStore } from '../stores/cockpit';
import { useSettingsStore } from '../stores/settings';

const store = useCockpitStore();
const runs = computed(() => store.runningOldestFirst);
// The idle limit under each card's "Since last step" comes from the settings.
const settings = useSettingsStore();
if (!settings.settings) void settings.load();
</script>

<template>
  <section aria-label="Running">
    <div class="sec-h">
      <h2>Running</h2>
      <span class="faint mono n">{{ runs.length }} running</span>
    </div>
    <div
      v-if="runs.length"
      class="runs"
    >
      <RunCard
        v-for="run in runs"
        :key="run.issue"
        :run="run"
      />
    </div>
    <LiveEmpty v-else />
  </section>
</template>

<style scoped>
.sec-h{display:flex;align-items:baseline;gap:.75rem;margin-bottom:.6rem}
.sec-h h2{margin:0;font-size:var(--t-lg);font-weight:600}
.n{font-size:var(--t-sm)}
.runs{display:grid;grid-template-columns:repeat(auto-fit,minmax(30rem,1fr));gap:1.25rem}
</style>
