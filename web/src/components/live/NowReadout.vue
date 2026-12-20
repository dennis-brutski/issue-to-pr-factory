<!-- prototype: readoutH -->
<script setup lang="ts">
import { computed } from 'vue';
import BasePill from '../base/BasePill.vue';
import StatusDot from '../base/StatusDot.vue';
import type { Activity, Run } from '../../types';
import StepArea from './StepArea.vue';
import StepNow from './StepNow.vue';

// `picked`: the step the reader chose in the activity list or the step area, null while the area follows the run.
const props = withDefaults(defineProps<{ run: Run; picked?: Activity | null }>(), { picked: null });
const emit = defineEmits<{ 'update:picked': [step: Activity | null] }>();

/** The step that runs now: the run's last one, while it runs. */
const step = computed(() => (props.run.status === 'running' ? props.run.steps.at(-1) : undefined));
const foot = computed(() => (step.value?.kind === 'agent' ? `session ${props.run.session ?? step.value.name}` : 'factory step'));
</script>

<template>
  <div
    v-if="step"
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
    <StepNow :run="run" />
    <StepArea
      :run="run"
      :picked="picked"
      @update:picked="emit('update:picked', $event)"
    />
  </div>
</template>

<style scoped>
.readout{--step-area:240px;width:clamp(21rem,32%,30rem);flex:none;border-left:1px solid var(--line);padding:1rem 1.25rem;display:flex;flex-direction:column;gap:.6rem;min-width:0}
.row{display:flex;align-items:center;gap:.6rem}
.grow{flex:1}
.ro-foot{font-size:var(--t-xs)}
</style>
