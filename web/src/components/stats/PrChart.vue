<!-- prototype: prChartH -->
<script setup lang="ts">
import { computed } from 'vue';
import BaseCard from '../base/BaseCard.vue';
import { pullRequestBars } from '../../model/stats';
import type { Stats } from '../../types';

const props = defineProps<{ stats: Stats }>();

const bars = computed(() => pullRequestBars(props.stats.pullRequestsByDay));
const label = computed(() => {
  const sum = (k: 'merged' | 'open' | 'draft' | 'closedUnmerged') => props.stats.pullRequestsByDay.reduce((n, d) => n + d[k], 0);
  return `Pull requests per day over ${props.stats.days} days: ${sum('merged')} merged, ${sum('open')} open, `
    + `${sum('draft')} draft, ${sum('closedUnmerged')} closed unmerged`;
});
</script>

<template>
  <BaseCard
    class="ch"
    aria-label="Pull requests by outcome"
  >
    <div class="head">
      <h2>Pull requests by outcome</h2>
      <span class="grow" />
      <div class="lgd">
        <span><i class="sw merged" />merged</span>
        <span><i class="sw open" />open</span>
        <span><i class="sw draft on" />draft</span>
        <span><i class="sw closedUnmerged" />closed unmerged</span>
      </div>
    </div>
    <div
      class="bars"
      role="img"
      :aria-label="label"
    >
      <div
        v-for="bar in bars"
        :key="bar.day"
        class="bar"
        :title="bar.title"
      >
        <span
          v-for="part in bar.parts"
          :key="part.kind"
          :class="[part.kind, { on: part.height > 0 }]"
          :style="{ height: `${part.height}%` }"
        />
      </div>
    </div>
    <div class="xax">
      <span>{{ stats.days }} days ago</span><span>today</span>
    </div>
  </BaseCard>
</template>

<style scoped>
.ch{padding:.9rem 1.1rem 1rem;display:flex;flex-direction:column;gap:.7rem;min-width:0}
.ch h2{margin:0;font-size:var(--t-sm);font-weight:600}
.head{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
.grow{flex:1}
.lgd{display:flex;gap:.9rem;font-size:var(--t-xs);color:var(--text-2);flex-wrap:wrap}
.lgd span{display:inline-flex;align-items:center;gap:.35rem}
.sw{width:.65rem;height:.65rem;border-radius:.15rem;display:inline-block}
.bars{display:flex;align-items:flex-end;gap:2px;height:8.5rem;border-bottom:1px solid var(--line-2)}
.bar{flex:1;display:flex;flex-direction:column-reverse;gap:1px;height:100%;min-width:0}
.bar span{display:block;border-radius:1px}
.merged{background:var(--done)}
.open{background:var(--run)}
.draft{background:var(--wait-bg)}
.draft.on{border:1.5px solid var(--wait)}
.sw.draft{background:transparent}
.closedUnmerged{background:var(--idle)}
.xax{display:flex;justify-content:space-between;font-size:var(--t-xs);color:var(--text-3);font-family:var(--f-mono)}
</style>
