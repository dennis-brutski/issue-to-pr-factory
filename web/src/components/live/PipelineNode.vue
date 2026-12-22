<!-- prototype: nodeH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import { spokenStep, type ShownStep, stepState, stepTime, stepWho } from '../../model/rounds';

// `pickable`: the step is a button that opens it. `on`: it is the opened one.
const props = withDefaults(defineProps<{ step: ShownStep; compact?: boolean; pickable?: boolean; on?: boolean }>(), { compact: false, pickable: false, on: false });
defineEmits<{ open: [] }>();

const time = computed(() => stepTime(props.step));
const what = computed(() => stepWho(props.step));
const state = computed(() => stepState(props.step));
</script>

<template>
  <component
    :is="pickable ? 'button' : 'div'"
    :type="pickable ? 'button' : undefined"
    :class="['nd', step.kind, `st-${step.status}`, compact && 'compact', on && 'on']"
    :title="`${step.name}: ${what}, ${state}`"
    :aria-label="pickable ? spokenStep(step) : undefined"
    :aria-pressed="pickable ? on : undefined"
    @click="pickable && $emit('open')"
  >
    <span class="shape">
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
    </span>
    <span class="nd-name">
      {{ step.name }}
    </span>
    <span class="nd-dur mono">
      {{ time }}
    </span>
    <span class="sr">{{ what }}, {{ state }}</span>
  </component>
</template>

<style scoped>
.nd{--sz:2.25rem;position:relative;width:var(--nw,6.25rem);flex:none;display:flex;flex-direction:column;align-items:center;text-align:center;gap:.28rem}
.nd .shape{width:var(--sz);height:var(--sz);display:grid;place-items:center;border:2px solid var(--line-2);background:var(--surface);color:var(--text-3);font-size:1rem;position:relative;z-index:1}
/* The connector lies over the step before: a click there is that step's. */
.nd::before{pointer-events:none}
button.nd{margin:0;padding:0;border:0;background:none;color:inherit;cursor:pointer;isolation:isolate;border-radius:var(--r-md)}
button.nd:hover .nd-name{text-decoration:underline;text-underline-offset:.2em}
button.nd::after{content:"";position:absolute;inset:-.4rem 0;z-index:-1;border-radius:var(--r-md)}
button.nd:focus-visible{outline:none}button.nd:focus-visible::after{outline:2px solid var(--focus);outline-offset:1px}
.nd.on::after{background:var(--run-bg);border:2px solid var(--run)}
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
