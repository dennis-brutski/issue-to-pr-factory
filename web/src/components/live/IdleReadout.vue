<!-- prototype: idleH -->
<script setup lang="ts">
import { computed } from 'vue';
import { useNow } from '../../composables/useNow';
import { clock } from '../../model/format';
import { useSettingsStore } from '../../stores/settings';
import type { Run } from '../../types';

/**
 * "Since last step": the time since the run's last step, and, once the settings are read,
 * "of NN:00 idle limit" with a gauge of how much of the limit has passed.
 * `fill` makes it as wide as its place (a run card); else it is at least 11rem and grows with its text.
 */
const props = defineProps<{ run: Run; fill?: boolean }>();
const now = useNow();
const settings = useSettingsStore();

const lastAt = computed(() => props.run.lastStepAt ?? props.run.startedAt);
// An ended run's idle time stops at its end.
const until = computed(() => props.run.endedAt ?? now.value);
const idleLimit = computed(() => (settings.idleMin === null ? null : clock(settings.idleMin * 60)));
// How much of the idle limit has passed, in whole percent up to 100; past 80 the gauge warns.
const idlePercent = computed(() => {
  if (settings.idleMin === null) return 0;
  const passed = (until.value - lastAt.value) / (settings.idleMin * 60_000);
  return Math.round(Math.min(100, Math.max(0, passed * 100)));
});
</script>

<template>
  <div :class="['idle-box', { fill }]">
    <div class="lbl">
      Since last step
    </div>
    <div class="idle-row">
      <span
        class="idle mono"
        data-idle
      >{{ clock((until - lastAt) / 1000) }}</span>
      <span
        v-if="idleLimit"
        class="mono faint limit"
        data-idle-limit
        title="A session that has been quiet this long is stopped"
      >of {{ idleLimit }} idle limit</span>
    </div>
    <div
      v-if="idleLimit"
      class="gauge"
      :class="{ warn: idlePercent > 80 }"
      role="meter"
      aria-label="Idle time"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="idlePercent"
    >
      <span :style="{ width: `${idlePercent}%` }" />
    </div>
  </div>
</template>

<style scoped>
.idle-box{min-width:11rem}
.idle-box.fill{min-width:0;width:100%}
.idle-row{display:flex;align-items:baseline;gap:.35rem;margin:.3rem 0 .4rem}
.idle{font-size:var(--t-lg);font-weight:500}
.limit{font-size:var(--t-xs);white-space:nowrap}
.gauge{height:.35rem;width:100%;border-radius:9px;background:var(--line-2);overflow:hidden}
.gauge>span{display:block;height:100%;background:var(--text-2);min-width:.35rem;border-radius:9px;transition:width .5s}
.gauge.warn>span{background:var(--wait)}
</style>
