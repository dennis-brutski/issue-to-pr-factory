<!-- prototype: liveWideH (Running, and at 3200 px the last 30 days; the inbox column comes with its page) -->
<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue';
import { stats as readStats } from '../api';
import LiveEmpty from '../components/live/LiveEmpty.vue';
import RunCard from '../components/live/RunCard.vue';
import CostChart from '../components/stats/CostChart.vue';
import PrChart from '../components/stats/PrChart.vue';
import StatsTiles from '../components/stats/StatsTiles.vue';
import { useMedia } from '../composables/useMedia';
import { useCockpitStore } from '../stores/cockpit';
import { useSettingsStore } from '../stores/settings';
import type { Stats } from '../types';

const store = useCockpitStore();
const runs = computed(() => store.runningOldestFirst);
// The idle limit under each card's "Since last step" comes from the settings.
const settings = useSettingsStore();
if (!settings.settings) void settings.load();

// Only a 4K screen has room for the last 30 days. They are read once it is that wide, then again every 5 minutes (the
// server caches them that long), as the screen stays open for days. Until a read works they are left out; a later
// failed read keeps the last ones.
const REREAD_MS = 5 * 60_000;
const big = useMedia('(min-width: 3200px)');
const stats = shallowRef<Stats | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;

async function read() {
  const r = await readStats(30);
  if (r.ok && big.value) stats.value = r.answer;
}

function stop() {
  clearInterval(timer);
  timer = undefined;
}

watch(big, (isBig) => {
  stop();
  if (!isBig) return;
  void read();
  timer = setInterval(() => void read(), REREAD_MS);
}, { immediate: true });
onUnmounted(stop);
</script>

<template>
  <div class="col">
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
    <section
      v-if="big && stats"
      aria-label="Last 30 days"
    >
      <div class="sec-h">
        <h2>Last 30 days</h2>
        <RouterLink
          to="/stats"
          class="faint all"
        >
          all stats
        </RouterLink>
      </div>
      <StatsTiles :stats="stats" />
      <div class="grid6">
        <PrChart
          class="s3"
          :stats="stats"
        />
        <CostChart
          class="s3"
          :stats="stats"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.col{display:grid;gap:1.5rem;min-width:0}
.sec-h{display:flex;align-items:baseline;gap:.75rem;margin-bottom:.6rem}
.sec-h h2{margin:0;font-size:var(--t-lg);font-weight:600}
.n{font-size:var(--t-sm)}
.all{font-size:var(--t-sm)}
.runs{display:grid;grid-template-columns:repeat(auto-fit,minmax(30rem,1fr));gap:1.25rem}
.grid6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:1rem;margin-top:1rem}
.s3{grid-column:span 3}
</style>
