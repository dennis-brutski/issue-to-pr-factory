<!-- prototype: nowBarH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseChip from '../base/BaseChip.vue';
import StatusDot from '../base/StatusDot.vue';
import { useNow } from '../../composables/useNow';
import { runningEntry, stepText } from '../../model/activity';
import { clock, kindTitle } from '../../model/format';
import { useCockpitStore } from '../../stores/cockpit';
import type { Run } from '../../types';

const props = defineProps<{ run: Run }>();
const now = useNow();
const store = useCockpitStore();

/** The step that runs now: the run's last one, while it runs. */
const step = computed(() => (props.run.status === 'running' ? props.run.steps.at(-1) : undefined));
/** What the step does: its title, else its command's first line. */
const title = computed(() => {
  const entry = runningEntry(props.run);
  if (!entry) return '';
  const t = stepText(entry);
  return t.title || t.lines[0];
});
const time = computed(() => clock((now.value - (props.run.lastStepAt ?? step.value?.at ?? now.value)) / 1000));
</script>

<template>
  <div
    v-if="step"
    :class="['now', store.halted && 'parked']"
  >
    <AppIcon
      v-if="store.halted"
      name="pause"
      class="pause"
    />
    <StatusDot
      v-else
      live
    />
    <b class="now-n">{{ step.name }}</b>
    <BaseChip
      :kind="step.kind === 'factory' ? 'factory' : 'default'"
      :title="kindTitle(step.kind)"
    >
      {{ step.kind }}
    </BaseChip>
    <span
      class="now-title"
      :title="title"
      data-now-title
    >{{ title }}</span>
    <span
      :class="['mono', 'now-t', store.halted && 'parked']"
      data-step-time
    >{{ time }}</span>
  </div>
</template>

<style scoped>
.now{height:36px;flex:none;display:flex;align-items:center;gap:.55rem;min-width:0;padding:0 .75rem;border-radius:var(--r-md);background:var(--run-bg);border:1px solid color-mix(in srgb,var(--run) 30%,transparent)}
.now.parked{background:var(--wait-bg);border-color:color-mix(in srgb,var(--wait) 30%,transparent)}
.pause{color:var(--wait);flex:none}
.now-n{white-space:nowrap;flex:none}
.now :deep(.chip){flex:none}
.now-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-2);font-size:var(--t-sm)}
.now-t{font-size:var(--t-lg);font-weight:500;color:var(--run);line-height:1;flex:none}.now-t.parked{color:var(--wait)}
</style>
