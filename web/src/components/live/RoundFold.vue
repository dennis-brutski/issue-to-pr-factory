<!-- prototype: the fold button in pipelineH, miniH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import { duration } from '../../model/format';
import { type Round, roundSeconds, type ShownStep } from '../../model/rounds';

const props = withDefaults(defineProps<{ round: Round; compact?: boolean }>(), { compact: false });
defineEmits<{ open: [] }>();

const failed = computed(() => props.round.steps.some((s) => s.status === 'failed'));
const names = computed(() => props.round.steps.map((s) => s.name).join(' → '));
const mini = (s: ShownStep) => [
  s.kind === 'agent' ? 'a' : 'f',
  { failed: 'x', running: 'r', next: 'n', done: '' }[s.status],
];
</script>

<template>
  <button
    type="button"
    :class="['fold', compact && 'compact']"
    aria-expanded="false"
    @click="$emit('open')"
  >
    <span
      class="mini"
      aria-hidden="true"
    >
      <span
        v-for="(s, i) in round.steps"
        :key="i"
        :class="mini(s)"
      />
    </span>
    <span>{{ names }}<template v-if="failed"> <b class="failed">✖ failed</b></template></span>
    <span class="grow" />
    <span class="mono faint">{{ duration(roundSeconds(round)) }}</span>
    <AppIcon name="chevD" />
  </button>
</template>

<style scoped>
.fold{grid-column:2;display:flex;align-items:center;gap:.75rem;padding:.4rem .7rem;border:1px solid var(--line);border-radius:var(--r-md);font-size:var(--t-sm);color:var(--text-2);background:var(--surface-2);cursor:pointer;text-align:left;width:100%;min-height:2.25rem}
.fold:hover{border-color:var(--line-2)}
.fold.compact{grid-column:1}
.mini{display:flex;align-items:center;gap:.25rem}
.mini span{width:.6rem;height:.6rem;border:1.5px solid var(--done)}
.mini .a{border-radius:50%}.mini .f{border-radius:.15rem}.mini .x{border-color:var(--fail);background:var(--fail)}.mini .r{border-color:var(--run);background:var(--run)}.mini .n{border-color:var(--line-2);border-style:dashed}
.failed{color:var(--fail)}
.grow{flex:1}
</style>
