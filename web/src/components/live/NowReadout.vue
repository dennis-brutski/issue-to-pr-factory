<!-- prototype: readoutH -->
<script setup lang="ts">
import { computed } from 'vue';
import BaseChip from '../base/BaseChip.vue';
import BasePill from '../base/BasePill.vue';
import StatusDot from '../base/StatusDot.vue';
import { useNow } from '../../composables/useNow';
import { clock, kindTitle } from '../../model/format';
import type { Run } from '../../types';

const props = defineProps<{ run: Run }>();
const now = useNow();

/** The step that runs now: the run's last one, while it runs. */
const step = computed(() => (props.run.status === 'running' ? props.run.steps.at(-1) : undefined));
const command = computed(() => (props.run.step && step.value?.kind === 'factory' ? `$ ${props.run.step}` : props.run.step));
const time = computed(() => clock((now.value - (props.run.lastStepAt ?? step.value?.at ?? now.value)) / 1000));
const foot = computed(() => (step.value?.kind === 'agent' ? `session ${props.run.session ?? step.value.name}` : 'factory step'));
</script>

<template>
  <div
    v-if="step"
    class="readout"
  >
    <div class="row">
      <span class="lbl">Now</span><span class="grow" />
      <BasePill
        tone="run"
        title="The run is going"
      >
        <StatusDot tone="run" />running
      </BasePill>
    </div>
    <div class="row name">
      <span class="ro-step">{{ step.name }}</span>
      <BaseChip
        :kind="step.kind === 'factory' ? 'factory' : 'default'"
        :title="kindTitle(step.kind)"
      >
        {{ step.kind }}
      </BaseChip>
    </div>
    <div
      v-if="command"
      class="mono ro-cmd ell"
      :title="command"
    >
      {{ command }}
    </div>
    <div class="ro-time mono">
      {{ time }}
    </div>
    <div class="faint ro-foot">
      {{ foot }}
    </div>
  </div>
</template>

<style scoped>
.readout{width:17.5rem;flex:none;border-left:1px solid var(--line);padding:1rem 1.25rem;display:flex;flex-direction:column;gap:.55rem}
.row{display:flex;align-items:center;gap:.5rem}
.row.name{align-items:baseline;flex-wrap:wrap}
.grow{flex:1}
.ro-step{font-size:var(--t-xl);font-weight:600;line-height:1.1}
.ro-cmd{font-size:var(--t-sm);background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r-md);padding:.4rem .6rem}
.ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ro-time{font-size:var(--t-2xl);font-weight:500;color:var(--run);line-height:1;letter-spacing:-.02em}
.ro-foot{font-size:var(--t-xs);margin-top:auto}
</style>
