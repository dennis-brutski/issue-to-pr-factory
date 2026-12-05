<!-- prototype: statsH, statsSkelH -->
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { stats as readStats } from '../api';
import BaseCard from '../components/base/BaseCard.vue';
import RefreshStatus from '../components/base/RefreshStatus.vue';
import CostChart from '../components/stats/CostChart.vue';
import PrChart from '../components/stats/PrChart.vue';
import StatsSkeleton from '../components/stats/StatsSkeleton.vue';
import StatsTiles from '../components/stats/StatsTiles.vue';
import { useCached } from '../composables/useCached';
import { duration } from '../model/format';
import { percentOfMost, weekLabel } from '../model/stats';
import type { Stats } from '../types';

type Days = 7 | 30 | 90;
const PERIODS: Days[] = [7, 30, 90];

const days = ref<Days>(30);
// Each period is kept apart, so an answer for another period never shows under the one chosen.
const read = useCached<Stats>(() => `/api/stats?days=${days.value}`, (fresh) => readStats(days.value, fresh));
/** The numbers shown last: they stay, marked busy, while a period not read before loads. */
const before = shallowRef<Stats | null>(null);
watch(read.data, (s) => { if (s) before.value = s; });
const stats = computed(() => read.data.value ?? (read.loading.value ? before.value : null));
const error = computed(() => (read.data.value || !read.error.value ? '' : `Could not load the stats: ${read.error.value}`));
/** The period chosen has no numbers yet and its read is under way. */
const loading = computed(() => read.loading.value && !read.data.value);

const rework = computed(() => {
  const r = stats.value?.rework;
  if (!r) return null;
  const once = r.issues - r.reworked;
  return { once, more: r.reworked, percent: r.issues ? Math.round((r.reworked / r.issues) * 100) : 0 };
});

const stops = computed(() => {
  const list = stats.value?.stopsByCause;
  if (!list) return null;
  const widths = percentOfMost(list.map((s) => s.count));
  return {
    rows: list.map((s, i) => ({ ...s, width: widths[i] })),
    label: `Why runs stop: ${list.map((s) => `${s.label} ${s.count}`).join(', ') || 'none'}`,
  };
});

const weeks = computed(() => {
  const list = stats.value?.timeByWeek;
  if (!list) return null;
  // A week's bar is as long as its share of the longest week.
  const lengths = percentOfMost(list.map((w) => w.machineMs + w.waitingMs));
  const rows = list.map((w, i) => {
    const total = w.machineMs + w.waitingMs;
    const share = (ms: number) => (total ? (ms / total) * lengths[i] : 0);
    return {
      week: weekLabel(w.week), machine: duration(w.machineMs / 1000), waiting: duration(w.waitingMs / 1000),
      machineWidth: share(w.machineMs), waitingWidth: share(w.waitingMs),
    };
  });
  return {
    rows,
    label: `Machine time and time waiting for you per week: ${rows.map((r) => `${r.week} ${r.machine} and ${r.waiting}`).join(', ')}`,
  };
});
</script>

<template>
  <div class="head">
    <h1 class="h1">
      Stats
    </h1>
    <span class="grow" />
    <RefreshStatus
      v-if="read.at.value !== null"
      :at="read.at.value"
      :reading="read.loading.value"
      :error="read.error.value"
      @reload="read.reload"
    />
    <div
      class="range"
      role="group"
      aria-label="Period"
    >
      <button
        v-for="p in PERIODS"
        :key="p"
        type="button"
        :aria-pressed="days === p"
        :title="`Show the last ${p} days`"
        @click="days = p"
      >
        {{ p }} days
      </button>
    </div>
  </div>
  <p
    v-if="error"
    role="alert"
    class="err"
  >
    {{ error }}
  </p>
  <StatsSkeleton
    v-if="!stats && !error"
    :days="days"
  />
  <div
    v-if="stats"
    class="body"
    :aria-busy="loading"
  >
    <StatsTiles :stats="stats" />
    <div class="grid6">
      <PrChart
        class="s4"
        :stats="stats"
      />
      <BaseCard
        v-if="rework"
        class="ch s2 rw"
        aria-label="Rework"
      >
        <h2>Rework</h2>
        <div>
          <span class="mono pc">{{ rework.percent }}%</span>
          <span class="dim note">of issues needed more than one round</span>
        </div>
        <div
          class="stack"
          role="img"
          :aria-label="`${rework.once} issues one round, ${rework.more} more than one`"
        >
          <span
            class="once"
            :style="{ flex: rework.once }"
          />
          <span
            class="more"
            :style="{ flex: rework.more }"
          />
        </div>
        <div class="lgd col">
          <span><i class="sw once" />1 round <b class="mono">{{ rework.once }}</b></span>
          <span><i class="sw more" />more than one <b class="mono">{{ rework.more }}</b></span>
        </div>
      </BaseCard>
      <BaseCard
        v-if="stops"
        class="ch s2"
        aria-label="Why runs stop"
      >
        <h2>Why runs stop <span class="faint mono n">{{ stats.totals.stops }}</span></h2>
        <div
          class="hbs"
          role="img"
          :aria-label="stops.label"
        >
          <div
            v-for="s in stops.rows"
            :key="s.label"
            class="hb"
          >
            <span class="dim ell">{{ s.label }}</span>
            <div>
              <div
                class="hb-t"
                :style="{ width: `${s.width}%` }"
              />
            </div>
            <span class="mono c">{{ s.count }}</span>
          </div>
        </div>
      </BaseCard>
      <BaseCard
        v-if="weeks"
        class="ch s2"
        aria-label="Time per week"
      >
        <h2>Time per week</h2>
        <div class="lgd">
          <span><i class="sw m" />machine</span>
          <span><i class="sw w" />waiting for you</span>
        </div>
        <div
          class="wks"
          role="img"
          :aria-label="weeks.label"
        >
          <div
            v-for="w in weeks.rows"
            :key="w.week"
            class="wk"
          >
            <span class="faint mono xs">{{ w.week }}</span>
            <div class="two">
              <span
                class="m"
                :style="{ width: `${w.machineWidth}%` }"
              />
              <span
                class="w"
                :class="{ on: w.waitingWidth > 0 }"
                :style="{ width: `${w.waitingWidth}%` }"
              />
            </div>
            <span class="mono xs c">{{ w.machine }} · {{ w.waiting }}</span>
          </div>
        </div>
        <div class="faint xs">
          all issues · machine time and time waiting for you
        </div>
      </BaseCard>
      <CostChart
        class="s2"
        :stats="stats"
      />
    </div>
  </div>
</template>

<style scoped>
.head{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
.h1{margin:0;font-size:var(--t-xl);font-weight:600;letter-spacing:-.01em;line-height:1.2}
.grow{flex:1}
.range{display:inline-flex;border:1px solid var(--line-2);border-radius:var(--r-md);padding:2px;gap:2px}
.range button{font-size:var(--t-sm);padding:.25rem .7rem;border:0;border-radius:.3rem;background:transparent;color:var(--text-2);cursor:pointer}
.range button[aria-pressed=true]{background:var(--surface-3);color:var(--text)}
.err{margin:0;color:var(--fail);font-size:var(--t-sm)}
/* As the page column around it, so the tiles and charts sit as before. */
.body{display:flex;flex-direction:column;gap:1rem;min-width:0}
.grid6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:1rem}
.s4{grid-column:span 4}
.s2{grid-column:span 2}
.ch{padding:.9rem 1.1rem 1rem;display:flex;flex-direction:column;gap:.7rem;min-width:0}
.ch h2{margin:0;font-size:var(--t-sm);font-weight:600}
.n{font-weight:400}
.pc{font-size:var(--t-2xl);font-weight:500}
.note{font-size:var(--t-sm)}
.xs{font-size:var(--t-xs)}
.c{text-align:right}
.ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lgd{display:flex;gap:.9rem;font-size:var(--t-xs);color:var(--text-2);flex-wrap:wrap}
.lgd span{display:inline-flex;align-items:center;gap:.35rem}
.lgd.col{flex-direction:column;gap:.3rem}
.lgd b{margin-left:auto}
.sw{width:.65rem;height:.65rem;border-radius:.15rem;display:inline-block}
.stack{display:flex;height:1.5rem;border-radius:.3rem;overflow:hidden;gap:2px}
.once{background:var(--done)}
.more{background:var(--wait)}
.hbs{display:flex;flex-direction:column;gap:.45rem}
.hb{display:grid;grid-template-columns:10rem minmax(0,1fr) 1.5rem;gap:.6rem;align-items:center;font-size:var(--t-sm)}
.hb-t{height:.8rem;border-radius:.2rem;background:var(--wait)}
.wks{display:flex;flex-direction:column;gap:.6rem}
.wk{display:grid;grid-template-columns:3rem minmax(0,1fr) 6.5rem;gap:.6rem;align-items:center;font-size:var(--t-sm)}
.two{display:flex;height:1.1rem;border-radius:.25rem;overflow:hidden}
.m{background:var(--run)}
.w{background:repeating-linear-gradient(135deg,var(--hatch) 0 4px,transparent 4px 8px)}
.w.on,.sw.w{border:1px dashed var(--wait)}
.sw.w{background:repeating-linear-gradient(135deg,var(--hatch) 0 3px,transparent 3px 6px)}
@media (max-width:1100px){.grid6>*{grid-column:span 6}}
</style>
