<!-- prototype: nodeH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import { clock, duration } from '../../model/format';
import type { ShownStep } from '../../model/rounds';

const props = withDefaults(defineProps<{ step: ShownStep; compact?: boolean }>(), { compact: false });

const time = computed(() => {
  const { status, seconds } = props.step;
  if (status === 'next' || seconds == null) return '';
  return status === 'running' ? clock(seconds) : duration(seconds);
});
const what = computed(() => (props.step.kind === 'agent' ? 'agent session' : 'factory step'));
const state = computed(() => (props.step.status === 'next' ? 'still to come' : props.step.status));
</script>

<template>
  <div
    :class="['nd', step.kind, `st-${step.status}`, compact && 'compact']"
    :title="`${step.name}: ${what}, ${state}`"
  >
    <div class="shape">
      <AppIcon
        v-if="step.status === 'done'"
        name="check"
      />
      <AppIcon
        v-else-if="step.status === 'failed'"
        name="x"
      />
      <svg
        v-else-if="step.status === 'running'"
        class="live"
        aria-hidden="true"
      >
        <circle
          cx="50%"
          cy="50%"
          r=".3rem"
        />
      </svg>
    </div>
    <div class="nd-name">
      {{ step.name }}
    </div>
    <div class="nd-dur mono">
      {{ time }}
    </div>
    <span class="sr">{{ what }}, {{ state }}</span>
  </div>
</template>

<style scoped>
.nd{--sz:2.25rem;position:relative;width:var(--nw,6.25rem);flex:none;display:flex;flex-direction:column;align-items:center;text-align:center;gap:.28rem}
.nd .shape{width:var(--sz);height:var(--sz);display:grid;place-items:center;border:2px solid var(--line-2);background:var(--surface);color:var(--text-3);font-size:1rem;position:relative;z-index:1}
.nd.agent .shape{border-radius:50%}.nd.factory .shape{border-radius:.4rem}
.nd.st-done .shape{border-color:var(--done);color:var(--done);background:var(--done-bg)}
.nd.st-failed .shape{border-color:var(--fail);color:var(--fail);background:var(--fail-bg)}
.nd.st-running .shape{border-color:var(--run);color:var(--run);background:var(--run-bg);box-shadow:var(--glow);animation:glow var(--d-pulse) ease-in-out infinite}
.nd.st-next .shape{border-style:dashed}
.nd:not(:first-child)::before,.nd.lead::before{content:"";position:absolute;top:calc(var(--sz)/2 - 1px);left:calc(-50% + var(--sz)/2 + 3px);width:calc(100% - var(--sz) - 6px);height:2px;background:var(--line-2)}
.nd.st-done::before,.nd.st-failed::before{background:color-mix(in srgb,var(--done) 50%,transparent)}
.nd.st-running::before{background:repeating-linear-gradient(90deg,var(--run) 0 .4rem,transparent .4rem .7rem);background-size:.7rem 2px;animation:flow .9s linear infinite}
.nd.st-next::before{background:repeating-linear-gradient(90deg,var(--line-2) 0 .3rem,transparent .3rem .6rem)}
.nd-name{font-size:var(--t-sm);font-weight:500;line-height:1.2}
.nd.st-next .nd-name{color:var(--text-3);font-weight:400}
.nd-dur{font-size:var(--t-xs);color:var(--text-3)}
.nd.st-running .nd-dur{color:var(--run);font-weight:600}
/* The dot fills the ring's inner box and is drawn at its centre: a box of its own would round to whole pixels apart from the ring and sit off-centre. */
.live{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.live circle{fill:var(--run);transform-box:view-box;transform-origin:50% 50%;animation:pulse var(--d-pulse) ease-in-out infinite}
.nd.compact{--sz:2rem;--nw:4.7rem;flex:1 1 var(--nw);width:auto;min-width:0;max-width:var(--nw)}.nd.compact .nd-name{font-size:var(--t-xs)}
</style>
