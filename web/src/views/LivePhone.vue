<!-- prototype: livePhoneH (the state card and Running: the inbox and queue counts, and Waits for you, come with their data) -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import BaseCard from '../components/base/BaseCard.vue';
import StatusDot from '../components/base/StatusDot.vue';
import LiveEmpty from '../components/live/LiveEmpty.vue';
import PhoneRunCard from '../components/live/PhoneRunCard.vue';
import WarningsPopover from '../components/shell/WarningsPopover.vue';
import { useCockpitStore } from '../stores/cockpit';

const store = useCockpitStore();
const runs = computed(() => [...store.running].sort((a, b) => a.startedAt - b.startedAt));
const warnings = computed(() => store.state?.warnings ?? []);
const warnOpen = ref(false);

/** The state card's heading, its tone and the line under it. */
const head = computed(() => {
  if (store.connection === 'offline') return { text: 'Factory offline', tone: 'idle', sub: 'reconnecting…' } as const;
  if (store.halted) return { text: 'Halted', tone: 'fail', sub: `factory ${store.state?.phase}` } as const;
  return { text: 'All fine', tone: 'run', sub: '' } as const;
});
</script>

<template>
  <BaseCard
    class="state"
    aria-label="Factory state"
  >
    <div class="head">
      <StatusDot :tone="head.tone" /><span :class="['head-t', head.tone]">{{ head.text }}</span>
    </div>
    <div
      v-if="head.sub"
      class="dim head-sub"
    >
      {{ head.sub }}
    </div>
    <div class="counts">
      <div data-count="running">
        <div class="mono n run">
          {{ runs.length }}
        </div>
        <div class="faint n-l">
          running
        </div>
      </div>
    </div>
    <div class="faint foot">
      <span>poll <span class="mono dim">{{ store.state?.poll ?? '—' }}</span></span>
      <template v-if="warnings.length">
        <span>·</span>
        <button
          class="linkbtn"
          type="button"
          data-warnings
          :aria-expanded="warnOpen"
          @click="warnOpen = !warnOpen"
        >
          ⚠ {{ warnings.length }} warning{{ warnings.length > 1 ? 's' : '' }}
        </button>
      </template>
    </div>
  </BaseCard>
  <WarningsPopover
    v-model:open="warnOpen"
    :warnings="warnings"
  />
  <section
    class="running"
    aria-label="Running"
  >
    <div class="sec-h">
      <h2>Running</h2>
      <span class="faint mono">{{ runs.length }}</span>
    </div>
    <PhoneRunCard
      v-for="run in runs"
      :key="run.issue"
      :run="run"
    />
    <LiveEmpty v-if="!runs.length" />
  </section>
</template>

<style scoped>
.state{padding:1rem;display:flex;flex-direction:column;gap:.75rem}
.head{display:flex;align-items:center;gap:.6rem}
.head-t{font-size:1.375rem;font-weight:600;color:var(--text)}
.head-t.fail{color:var(--fail)}.head-t.idle{color:var(--text-2)}
.head-sub{font-size:var(--t-sm);margin-top:-.4rem}
.counts{display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem}
.n{font-size:2rem;font-weight:500;line-height:1}.n.run{color:var(--run)}
.n-l{font-size:var(--t-xs);margin-top:.25rem}
.foot{font-size:var(--t-xs);display:flex;gap:.5rem;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:.6rem}
.linkbtn{background:none;border:0;padding:0;font:inherit;cursor:pointer;color:var(--wait);text-decoration:none}
.running{display:flex;flex-direction:column;gap:.6rem}
.sec-h{display:flex;justify-content:space-between;align-items:baseline}
.sec-h h2{margin:0;font-size:var(--t-lg)}
</style>
