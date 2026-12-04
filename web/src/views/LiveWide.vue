<!-- prototype: liveWideH (Running and Waits for you: the 30-day stats come with their page) -->
<script setup lang="ts">
import { computed } from 'vue';
import InboxCard from '../components/inbox/InboxCard.vue';
import InboxEmpty from '../components/inbox/InboxEmpty.vue';
import LiveEmpty from '../components/live/LiveEmpty.vue';
import RunCard from '../components/live/RunCard.vue';
import { useCockpitStore } from '../stores/cockpit';
import { useInboxStore } from '../stores/inbox';

const store = useCockpitStore();
const runs = computed(() => store.runningOldestFirst);
const inbox = useInboxStore();
</script>

<template>
  <div class="cols">
    <section
      class="running"
      aria-label="Running"
    >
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
      class="waits"
      aria-label="Waits for you"
    >
      <div class="sec-h">
        <h2>Waits for you</h2>
        <span class="badge">{{ inbox.count }}</span>
      </div>
      <div
        v-if="inbox.count"
        class="icols"
      >
        <InboxCard
          v-for="entry in inbox.items"
          :key="`${entry.kind}-${entry.item.number}`"
          :entry="entry"
          compact
        />
      </div>
      <InboxEmpty v-else />
    </section>
  </div>
</template>

<style scoped>
.sec-h{display:flex;align-items:baseline;gap:.75rem;margin-bottom:.6rem}
.sec-h h2{margin:0;font-size:var(--t-lg);font-weight:600}
.n{font-size:var(--t-sm)}
.runs{display:grid;grid-template-columns:repeat(auto-fit,minmax(30rem,1fr));gap:1.25rem}
.cols{display:grid;gap:1.5rem;align-items:start}
.cols>section{min-width:0}
.badge{min-width:1.25rem;height:1.25rem;padding:0 .35rem;border-radius:999px;background:var(--wait);color:var(--on-wait);font-size:var(--t-xs);font-weight:700;display:inline-grid;place-items:center}
.icols{display:grid;grid-template-columns:repeat(auto-fill,minmax(24rem,1fr));gap:1rem;align-items:start}
/* On a 4K screen the inbox is a column beside the runs (prototype: big). */
@media (min-width:3200px){.cols{grid-template-columns:minmax(0,1fr) 28rem}.icols{grid-template-columns:1fr}}
</style>
