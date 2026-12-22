<!-- prototype: runPhoneH, liveConnectingH -->
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '../components/base/AppIcon.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseChip from '../components/base/BaseChip.vue';
import IssueTag from '../components/base/IssueTag.vue';
import RepoTag from '../components/base/RepoTag.vue';
import ActivityFeed from '../components/live/ActivityFeed.vue';
import LiveConnecting from '../components/live/LiveConnecting.vue';
import LiveRefusals from '../components/live/LiveRefusals.vue';
import NotRunning from '../components/live/NotRunning.vue';
import StepArea from '../components/live/StepArea.vue';
import StepNow from '../components/live/StepNow.vue';
import StopButton from '../components/live/StopButton.vue';
import VerticalSteps from '../components/live/VerticalSteps.vue';
import { useLiveStep } from '../composables/useLiveStep';
import { useMedia } from '../composables/useMedia';
import { useNow } from '../composables/useNow';
import { useOpenRounds } from '../composables/useOpenRounds';
import { useRepoLink } from '../composables/useRepoLink';
import { askedRun, useShownRun } from '../composables/useShownRun';
import { clock, duration } from '../model/format';
import { rounds, roundSeconds, type ShownStep } from '../model/rounds';
import { usageOf } from '../model/usage';
import { runKey, useCockpitStore } from '../stores/cockpit';

const store = useCockpitStore();
const route = useRoute();
const now = useNow();
const run = useShownRun();
const link = useRepoLink();
// An ended run's clocks stop at its end.
const since = (ms: number) => clock(((run.value?.endedAt ?? now.value) - ms) / 1000);

const listed = ref(false);
const step = useLiveStep(run);
const open = useOpenRounds(run);
const area = ref<InstanceType<typeof StepArea> | null>(null);
const still = useMedia('(prefers-reduced-motion: reduce)');
/** Opens a step and brings the step area, which is under the list, into view. Its round stays unfolded when a new one starts. */
async function show(s: ShownStep, round: number) {
  open.keep(round);
  step.open(s);
  await nextTick();
  const el: unknown = area.value?.$el;
  if (el instanceof HTMLElement) el.scrollIntoView({ block: 'start', behavior: still.value ? 'auto' : 'smooth' });
}

const asked = computed(() => askedRun(route));
const running = computed(() => run.value?.status === 'running');
const all = computed(() => (run.value ? rounds(run.value, now.value) : []));
const last = computed(() => all.value.at(-1));
const old = computed(() => all.value.slice(0, -1));
const used = computed(() => (run.value ? usageOf(run.value) : null));

const failedStep = (steps: ShownStep[]) => steps.find((s) => s.status === 'failed');
const mini = (s: ShownStep) => [s.kind === 'agent' ? 'a' : 'f', { failed: 'x', running: 'r', next: 'n', done: '' }[s.status]];
</script>

<template>
  <LiveConnecting
    v-if="!store.state"
    :since="store.frozenAt"
    phone
  />
  <NotRunning
    v-else-if="!run"
    :issue="asked?.issue ?? 0"
    :target="asked?.target"
  >
    <RouterLink
      :to="link('/live')"
      class="back-live"
    >
      Back to Live
    </RouterLink>
  </NotRunning>
  <template v-else>
    <div class="head">
      <RouterLink
        :to="link('/live')"
        class="back"
        aria-label="Back to Live"
      >
        <AppIcon name="back" />
      </RouterLink>
      <RepoTag :target="run.target" />
      <IssueTag :issue="run.issue" />
      <BaseChip
        kind="running"
        title="The stage this run is in"
      >
        {{ run.stage }}
      </BaseChip>
      <span class="grow" />
      <StopButton
        v-if="running"
        :key="runKey(run)"
        :target="run.target ?? ''"
        :issue="run.issue"
      />
    </div>
    <h1 class="h1">
      {{ run.title }}
    </h1>
    <div class="times">
      <div>
        <div class="lbl">
          Elapsed
        </div>
        <div
          class="mono big"
          data-elapsed
        >
          {{ since(run.startedAt) }}
        </div>
      </div>
      <div>
        <div class="lbl">
          Since last step
        </div>
        <div
          class="mono idle"
          data-idle
        >
          {{ since(run.lastStepAt ?? run.startedAt) }}
        </div>
      </div>
    </div>
    <div @keydown.esc="step.follow()">
      <template
        v-for="(r, i) in old"
        :key="i"
      >
        <button
          type="button"
          class="fold"
          :aria-expanded="open.has(i)"
          @click="open.toggle(i)"
        >
          <span class="lbl">Round {{ i + 1 }}</span>
          <span
            class="mini"
            aria-hidden="true"
          >
            <span
              v-for="(s, j) in r.steps"
              :key="j"
              :class="mini(s)"
            />
          </span>
          <span class="grow" />
          <span class="mono faint fold-t">{{ duration(roundSeconds(r)) }}<template v-if="failedStep(r.steps)"> · ✖ {{ failedStep(r.steps)?.name }}</template></span>
          <AppIcon
            name="chevD"
            class="fold-i"
          />
        </button>
        <div
          v-if="open.has(i)"
          class="unfolded"
        >
          <VerticalSteps
            :steps="r.steps"
            :live="step"
            @open="(s) => show(s, i)"
          />
        </div>
      </template>
      <div
        v-if="last?.loop"
        class="faint loop"
      >
        <AppIcon
          name="loop"
          class="loop-i"
        /><span class="lbl loop-n">Round {{ all.length }}</span>{{ last.loop }}
      </div>
      <VerticalSteps
        v-if="last"
        :steps="last.steps"
        :parked="store.halted"
        :live="step"
        @open="(s) => show(s, all.length - 1)"
      />
    </div>
    <template v-if="step.current">
      <StepNow
        :run="run"
        :step="step"
      />
      <StepArea
        :key="runKey(run)"
        ref="area"
        class="area"
        :step="step"
        phone
      />
    </template>
    <BaseCard
      as="details"
      class="act"
      open
    >
      <summary>
        <AppIcon name="chevR" />Activity<span class="faint act-n">{{ run.activity.length }} steps</span>
      </summary>
      <ActivityFeed
        :activity="run.activity"
        :limit="12"
        :running="running"
        :marked="step.index"
        :pickable="!!step.current"
        @pick="step.pick"
        @keydown.esc="step.follow()"
      />
    </BaseCard>
    <BaseCard
      class="usage"
      aria-label="Usage"
    >
      <div
        data-u="cost"
        title="What the run has cost so far: an estimate at API list price, not your bill"
      >
        <div class="faint u-l">
          cost
        </div>
        <div class="mono u-v">
          {{ used?.cost }}
        </div>
      </div>
      <div>
        <div class="faint u-l">
          in · cached
        </div>
        <div class="mono u-v">
          {{ used?.tin }} · {{ used?.cached }}
        </div>
      </div>
      <div>
        <div class="faint u-l">
          out
        </div>
        <div class="mono u-v">
          {{ used?.tout }}
        </div>
      </div>
      <div
        v-if="used?.note"
        class="faint counted"
        data-counted
      >
        {{ used.note }}
      </div>
      <button
        v-if="run.denials"
        type="button"
        class="denied"
        :aria-expanded="listed"
        @click="listed = !listed"
      >
        <AppIcon name="warn" />{{ run.denials }} denied <span class="faint denied-n">a tool the agent tried was refused</span><AppIcon
          name="chevR"
          class="chev"
        />
      </button>
      <div
        v-if="listed && run.denials"
        class="listed"
      >
        <LiveRefusals :run="run" />
      </div>
    </BaseCard>
  </template>
</template>

<style scoped>
.head{display:flex;align-items:center;gap:.5rem}
.back{display:inline-grid;place-items:center;min-height:2.95rem;width:2.95rem;border-radius:var(--r-md);color:var(--text-2);font-size:1.3rem;text-decoration:none}
.back:hover{background:var(--surface-2);color:var(--text)}
.back-live{color:var(--run)}
.grow{flex:1}
.h1{margin:0;font-size:1.375rem;font-weight:600;line-height:1.25;overflow-wrap:anywhere}
.times{display:grid;grid-template-columns:auto 1fr;gap:1.25rem;align-items:end}
.big{font-size:2rem;font-weight:500;line-height:1;margin-top:.3rem}
.idle{font-size:var(--t-lg);font-weight:500;margin-top:.3rem}
.fold{display:flex;align-items:center;gap:.75rem;padding:.4rem .7rem;border:1px solid var(--line);border-radius:var(--r-md);font-size:var(--t-sm);color:var(--text-2);background:var(--surface-2);margin:0 0 .5rem;min-height:2.95rem;width:100%;text-align:left;cursor:pointer}
.fold-i{transition:transform var(--d-fast)}.fold[aria-expanded=true] .fold-i{transform:rotate(180deg)}
.unfolded{margin-bottom:.5rem}
/* Scrolled into view, the step area leaves room for the Now bar above it. */
.area{scroll-margin-top:calc(36px + 1.5rem)}
.fold-t{font-size:var(--t-xs)}
.mini{display:flex;align-items:center;gap:.25rem}
.mini span{width:.6rem;height:.6rem;border:1.5px solid var(--done)}
.mini .a{border-radius:50%}.mini .f{border-radius:.15rem}.mini .x{border-color:var(--fail);background:var(--fail)}.mini .r{border-color:var(--run);background:var(--run)}.mini .n{border-color:var(--line-2);border-style:dashed}
.loop{display:flex;align-items:center;gap:.4rem;margin:.5rem 0 .35rem;font-size:var(--t-xs)}
.loop-i{color:var(--fail)}.loop-n{color:var(--text)}
.usage{padding:.9rem;display:grid;grid-template-columns:repeat(3,1fr);gap:.75rem}
.u-l{font-size:var(--t-xs)}.u-v{font-size:var(--t-lg)}
.denied{grid-column:span 3;color:var(--wait);font-size:var(--t-sm);font-weight:600;display:flex;gap:.4rem;align-items:center;min-height:2.95rem;padding:0;border:0;background:none;text-align:left;cursor:pointer}
.chev{margin-left:auto}.denied[aria-expanded=true] .chev{transform:rotate(90deg)}
.listed{grid-column:span 3}
.counted{grid-column:span 3;font-size:var(--t-xs)}
.denied-n{font-weight:400;font-size:var(--t-xs)}
summary{display:flex;align-items:center;gap:.6rem;min-height:2.95rem;padding:0 .9rem;font-weight:600;cursor:pointer;list-style:none}
.act-n{font-weight:400;font-size:var(--t-sm)}
.act[open] summary .ico{transform:rotate(90deg)}
.act :deep(.feed){max-height:20rem}
.act :deep(.fr){min-height:2.75rem;align-items:center}
.act :deep(.fr.empty){display:flex}
</style>
