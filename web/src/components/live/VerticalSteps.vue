<!-- prototype: .vl, .vr, vs (in runPhoneH) -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseChip from '../base/BaseChip.vue';
import StatusDot from '../base/StatusDot.vue';
import type { LiveStep } from '../../composables/useLiveStep';
import { kindTitle } from '../../model/format';
import { spokenStep, type ShownStep, stepTime } from '../../model/rounds';

// `parked`: the factory is halted, so the running step waits rather than runs.
// `live`: what decides the step on screen; while a run goes on, its steps are buttons that open them.
const props = defineProps<{ steps: ShownStep[]; parked?: boolean; live: LiveStep }>();
defineEmits<{ open: [step: ShownStep] }>();

/** The last step that has started, running or ended: the steps still to come are listed apart, under it. */
const at = computed(() => props.steps.findLastIndex((s) => s.status !== 'next'));
const before = computed(() => (at.value < 0 ? props.steps : props.steps.slice(0, at.value + 1)));
const after = computed(() => (at.value < 0 ? [] : props.steps.slice(at.value + 1)));

const tone = (s: ShownStep) => (s.status === 'running' ? (props.parked ? 'wait' : 'run') : s.status === 'failed' ? 'fail' : s.status === 'next' ? 'next' : '');
/** What a row's button says; a row is one while the run goes on. */
const row = (s: ShownStep) => (props.live.current
  ? { type: 'button', 'aria-label': spokenStep(s), 'aria-pressed': props.live.isOpen(s) } : {});
</script>

<template>
  <ol class="vl">
    <li
      v-for="(s, i) in before"
      :key="i"
      :class="['vr', s.status === 'running' && 'cur']"
    >
      <component
        :is="live.current ? 'button' : 'div'"
        v-bind="row(s)"
        :class="['vb', live.isOpen(s) && 'on']"
        @click="live.current && $emit('open', s)"
      >
        <span :class="['vs', s.kind === 'agent' ? 'a' : 'f', tone(s)]">
          <StatusDot
            v-if="tone(s) === 'run'"
            live
          />
          <AppIcon
            v-else-if="tone(s) === 'wait'"
            name="pause"
          />
          <AppIcon
            v-else-if="tone(s) === 'fail'"
            name="x"
          />
          <AppIcon
            v-else-if="tone(s) === ''"
            name="check"
          />
        </span>
        <span :class="['name', s.status]"><span data-name>{{ s.name }}</span><BaseChip
          v-if="s.status !== 'next'"
          :kind="s.kind === 'factory' ? 'factory' : 'default'"
          :title="kindTitle(s.kind)"
        >{{ s.kind }}</BaseChip></span>
        <span
          :class="['mono', 'time', s.status]"
          data-time
        >{{ stepTime(s) }}</span>
      </component>
    </li>
  </ol>
  <ol
    v-if="after.length"
    class="vl later"
  >
    <li
      v-for="(s, i) in after"
      :key="i"
      class="vr"
    >
      <component
        :is="live.current ? 'button' : 'div'"
        v-bind="row(s)"
        :class="['vb', live.isOpen(s) && 'on']"
        @click="live.current && $emit('open', s)"
      >
        <span :class="['vs', s.kind === 'agent' ? 'a' : 'f', tone(s)]" />
        <span :class="['name', s.status]"><span data-name>{{ s.name }}</span></span>
        <span
          :class="['mono', 'time', s.status]"
          data-time
        >{{ stepTime(s) }}</span>
      </component>
    </li>
  </ol>
</template>

<style scoped>
.vl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.vl.later{opacity:.8}
.vr{position:relative}
/* A row reaches a little past the list on both sides, so an opened one has room around its step. */
.vb{display:grid;grid-template-columns:2rem minmax(0,1fr) auto;gap:.75rem;align-items:center;width:calc(100% + 1rem);min-height:max(44px,2.95rem);margin:0 -.5rem;padding:.4rem .5rem;border:0;border-radius:var(--r-md);background:none;color:inherit;text-align:left}
button.vb{cursor:pointer}
button.vb:focus-visible{outline-offset:-2px}
.vb.on{background:var(--run-bg);box-shadow:inset 0 0 0 2px var(--run)}
.vr::before{content:"";z-index:1;pointer-events:none;position:absolute;left:1rem;top:-.45rem;height:.9rem;width:2px;background:var(--line-2);transform:translateX(-50%)}
.vr:first-child::before{display:none}
.vr.cur::before{background:repeating-linear-gradient(180deg,var(--run) 0 .3rem,transparent .3rem .5rem);background-size:2px .5rem;animation:flowv .9s linear infinite}
.vs{width:2rem;height:2rem;display:grid;place-items:center;border:2px solid var(--done);color:var(--done);background:var(--done-bg);font-size:.85rem;position:relative;z-index:1}
.vs.a{border-radius:50%}.vs.f{border-radius:.35rem}
.vs.wait{border-color:var(--wait);color:var(--wait);background:var(--wait-bg)}.vs.fail{border-color:var(--fail);color:var(--fail);background:var(--fail-bg)}
.vs.run{border-color:var(--run);color:var(--run);background:var(--run-bg);box-shadow:var(--glow);animation:glow var(--d-pulse) ease-in-out infinite}
.vs.next{border-color:var(--line-2);border-style:dashed;background:transparent}
.name{font-weight:500;display:flex;gap:.5rem;align-items:center;min-width:0;overflow-wrap:anywhere}
.name.running{color:var(--run)}.name.next{color:var(--text-3);font-weight:400}
.time{font-size:var(--t-xs);color:var(--text-3)}.time.running{color:var(--run)}
</style>
