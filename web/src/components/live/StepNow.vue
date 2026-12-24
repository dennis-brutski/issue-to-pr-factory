<!-- prototype: nowBarH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseChip from '../base/BaseChip.vue';
import StatusDot from '../base/StatusDot.vue';
import { useNow } from '../../composables/useNow';
import type { LiveStep } from '../../composables/useLiveStep';
import { stepText } from '../../model/activity';
import { stepLabel } from '../../model/factoryStep';
import { clock, kindTitle, spacedDuration } from '../../model/format';
import { useCockpitStore } from '../../stores/cockpit';
import type { Run } from '../../types';

const props = defineProps<{ run: Run; step: LiveStep }>();
const now = useNow();
const store = useCockpitStore();

/** What the step does: its title, else its command's first line. A factory step's name is there already. */
const title = computed(() => {
  if (!props.step.entry) return '';
  if (props.step.entry.session === 'factory') return props.step.entry.text === props.step.current?.name ? '' : props.step.entry.text;
  const t = stepText(props.step.entry);
  return t.title || t.lines[0];
});
const spent = computed(() => now.value - (props.run.lastStepAt ?? props.step.current?.at ?? now.value));
const time = computed(() => clock(spent.value / 1000));
/** How the step's time compares with how long it usually takes; null when that is not known. */
const usual = computed(() => {
  const ms = props.step.current?.detail?.usualMs;
  if (!ms) return null;
  const over = spent.value > ms;
  const typical = spacedDuration(ms / 1000);
  return { over, text: over ? `longer than usual (${typical})` : `usually ${typical}`, percent: Math.min(100, Math.max(0, (100 * spent.value) / ms)) };
});
</script>

<template>
  <div
    v-if="step.current"
    :class="['now', store.halted && 'parked', usual?.over && 'late']"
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
    <b class="now-n">{{ stepLabel(step.current.name) }}</b>
    <BaseChip
      :kind="step.current.kind === 'factory' ? 'factory' : 'default'"
      :title="kindTitle(step.current.kind)"
    >
      {{ step.current.kind }}
    </BaseChip>
    <span
      class="now-title"
      :title="title"
      data-now-title
    >{{ title }}</span>
    <span
      v-if="usual"
      :class="['now-u', usual.over && 'over']"
      data-usual
    >{{ usual.text }}</span>
    <span
      :class="['mono', 'now-t', store.halted && 'parked']"
      data-step-time
    >{{ time }}</span>
    <span
      v-if="usual"
      :class="['now-p', usual.over && 'over']"
      :style="{ width: `${usual.percent}%` }"
      aria-hidden="true"
      data-progress
    />
  </div>
</template>

<style scoped>
.now{container-type:inline-size;position:relative;overflow:hidden;height:36px;flex:none;display:flex;align-items:center;gap:.55rem;min-width:0;padding:0 .75rem;border-radius:var(--r-md);background:var(--run-bg);border:1px solid color-mix(in srgb,var(--run) 30%,transparent)}
.now.parked{background:var(--wait-bg);border-color:color-mix(in srgb,var(--wait) 30%,transparent)}
.pause{color:var(--wait);flex:none}
.now-n{white-space:nowrap;flex:none}
.now :deep(.chip){flex:none}
.now-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-2);font-size:var(--t-sm)}
.now-t{font-size:var(--t-lg);font-weight:500;color:var(--run);line-height:1;flex:none}.now-t.parked{color:var(--wait)}
.now-u{flex:none;white-space:nowrap;font-size:var(--t-sm);color:var(--text-2)}.now-u.over{color:var(--wait)}
.now-p{position:absolute;left:0;bottom:0;height:3px;background:var(--run)}.now-p.over{background:var(--wait)}
/* A narrow bar keeps the time whole: smaller words, and past the usual time no chip. */
@container (max-width:24rem){.now-u{font-size:var(--t-xs)}.now.late :deep(.chip){display:none}}
</style>
