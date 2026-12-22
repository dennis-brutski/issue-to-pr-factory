<!-- prototype: readoutH -->
<script setup lang="ts">
import { computed } from 'vue';
import BasePill from '../base/BasePill.vue';
import StatusDot from '../base/StatusDot.vue';
import type { LiveStep } from '../../composables/useLiveStep';
import type { Run } from '../../types';
import StepArea from './StepArea.vue';
import StepNow from './StepNow.vue';

const props = defineProps<{ run: Run; step: LiveStep }>();

const foot = computed(() => {
  const now = props.step.current;
  return now?.kind === 'agent' ? `session ${props.run.session ?? now.name}` : 'factory step';
});
</script>

<template>
  <div
    v-if="step.current"
    class="readout"
  >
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
.readout{--step-area:240px;width:clamp(21rem,32%,30rem);flex:none;border-left:1px solid var(--line);padding:1rem 1.25rem;display:flex;flex-direction:column;gap:.6rem;min-width:0}
.row{display:flex;align-items:center;gap:.6rem}
.grow{flex:1}
.ro-foot{font-size:var(--t-xs)}
</style>
