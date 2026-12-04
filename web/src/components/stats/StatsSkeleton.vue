<!-- prototype: statsSkelH (the tiles and charts while the stats load; the page keeps its header and period switch) -->
<script setup lang="ts">
import { computed } from 'vue';
import BaseCard from '../base/BaseCard.vue';

const props = defineProps<{ days: number }>();

const TILES: [string, number][] = [['pull requests', 35], ['merged', 30], ['stops', 25], ['cost', 45], ['median time to PR', 40]];
const HEIGHTS = [40, 55, 35, 60, 70, 45, 30, 50, 65, 80, 55, 40, 60, 75, 50];
// A bar per day, at most 30, as the charts draw.
const bars = computed(() => Array.from({ length: Math.min(props.days, 30) }, (_, i) => i));
// The rows of a list chart: the label's width, then the bar's.
const ROWS = [[40, 45], [30, 30], [45, 20], [35, 35], [25, 15]];
const LISTS: [string, number][] = [['Why runs stop', 5], ['Time per issue', 4]];
</script>

<template>
  <div
    class="tiles"
    aria-busy="true"
  >
    <span
      class="sr"
      role="status"
    >Loading…</span>
    <BaseCard
      v-for="[label, w] in TILES"
      :key="label"
      as="div"
      class="sk-tile"
    >
      <div class="lbl">
        {{ label }}
      </div>
      <span
        class="sk"
        :style="{ height: '2rem', width: `${w}%`, marginTop: '.45rem' }"
      />
    </BaseCard>
  </div>
  <div
    class="grid6"
    aria-hidden="true"
  >
    <BaseCard class="ch s4">
      <h2>Pull requests by outcome</h2>
      <div
        class="bars"
        data-bars
      >
        <span
          v-for="i in bars"
          :key="i"
          class="sk bar"
          :style="{ height: `${HEIGHTS[i % HEIGHTS.length]}%` }"
        />
      </div>
    </BaseCard>
    <BaseCard class="ch s2">
      <h2>Rework</h2>
      <span
        class="sk"
        style="height:2.25rem;width:35%"
      />
      <span
        class="sk"
        style="height:.75rem;width:100%"
      />
      <div class="rows">
        <div
          v-for="([a, b], i) in ROWS.slice(0, 3)"
          :key="i"
          class="row"
        >
          <span
            class="sk q"
            :style="{ width: `${a}%` }"
          /><span
            class="sk"
            :style="{ width: `${b}%` }"
          />
        </div>
      </div>
    </BaseCard>
    <BaseCard
      v-for="[title, n] in LISTS"
      :key="title"
      class="ch s2"
    >
      <h2>{{ title }}</h2>
      <div class="rows">
        <div
          v-for="([a, b], i) in ROWS.slice(0, n)"
          :key="i"
          class="row"
        >
          <span
            class="sk q"
            :style="{ width: `${a}%` }"
          /><span
            class="sk"
            :style="{ width: `${b}%` }"
          />
        </div>
      </div>
    </BaseCard>
    <BaseCard class="ch s2">
      <h2>Cost per day</h2>
      <div
        class="bars low"
        data-bars
      >
        <span
          v-for="i in bars"
          :key="i"
          class="sk q bar"
          :style="{ height: `${HEIGHTS[(i + 5) % HEIGHTS.length]}%` }"
        />
      </div>
    </BaseCard>
  </div>
</template>

<style scoped>
/* As StatsTiles and the charts. */
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:1rem}
.sk-tile{padding:.85rem 1rem}
.grid6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:1rem}
.s4{grid-column:span 4}
.s2{grid-column:span 2}
.ch{padding:.9rem 1.1rem 1rem;display:flex;flex-direction:column;gap:.7rem;min-width:0}
.ch h2{margin:0;font-size:var(--t-sm);font-weight:600}
.bars{display:flex;align-items:flex-end;gap:2px;height:8.5rem;border-bottom:1px solid var(--line-2)}
.bars.low{height:7rem}
.bar{flex:1;border-radius:2px 2px 0 0}
.rows{display:flex;flex-direction:column;gap:.8rem;padding-top:.2rem}
.row{display:flex;gap:.75rem;align-items:center}
@media (max-width:1100px){.grid6>*{grid-column:span 6}}
</style>
