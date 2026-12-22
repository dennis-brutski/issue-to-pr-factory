<!-- prototype: readoutH -->
<script setup lang="ts">
import { computed } from 'vue';
import BasePill from '../base/BasePill.vue';
import StatusDot from '../base/StatusDot.vue';
import type { LiveStep } from '../../composables/useLiveStep';
import { useNowWidth } from '../../composables/useNowWidth';
import type { Run } from '../../types';
import NowDivider from './NowDivider.vue';
import StepArea from './StepArea.vue';
import StepNow from './StepNow.vue';

const props = defineProps<{ run: Run; step: LiveStep }>();

const { width } = useNowWidth();

const foot = computed(() => {
  const now = props.step.current;
  return now?.kind === 'agent' ? `session ${props.run.session ?? now.name}` : 'factory step';
});
</script>

<template>
  <div
    v-if="step.current"
    class="readout"
    :style="width === null ? undefined : { '--now-width': `${width}px` }"
  >
    <NowDivider />
    <div class="row">
      <span class="lbl">Now</span>
      <span class="faint ro-foot">{{ foot }}</span>
      <span class="grow" />
      <BasePill
        tone="run"
        title="The run is going"
      >
        <StatusDot tone="run" />running
      </BasePill>
    </div>
    <StepNow
      :run="run"
      :step="step"
    />
    <StepArea :step="step" />
  </div>
</template>

<style scoped>
/* The width the owner dragged, or the normal one; NowDivider.vue names the same limits. */
.readout{--step-area:240px;position:relative;width:clamp(21rem,var(--now-width,clamp(21rem,32%,30rem)),70%);flex:none;border-left:1px solid var(--line);padding:1rem 1.25rem;display:flex;flex-direction:column;gap:.6rem;min-width:0}
.row{display:flex;align-items:center;gap:.6rem}
.grow{flex:1}
.ro-foot{font-size:var(--t-xs)}
</style>
