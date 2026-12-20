<!-- prototype: the run cards in livePhoneH, .pcard, .ministrip -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseCard from '../base/BaseCard.vue';
import BaseChip from '../base/BaseChip.vue';
import IssueTag from '../base/IssueTag.vue';
import RepoTag from '../base/RepoTag.vue';
import { useNow } from '../../composables/useNow';
import { useRepoLink } from '../../composables/useRepoLink';
import { closedLines, commandOf } from '../../model/activity';
import { ago } from '../../model/format';
import { rounds, type ShownStep } from '../../model/rounds';
import { useCockpitStore } from '../../stores/cockpit';
import { useReposStore } from '../../stores/repos';
import type { Run } from '../../types';

const props = defineProps<{ run: Run }>();
const store = useCockpitStore();
const repos = useReposStore();
const link = useRepoLink();
const now = useNow();

const steps = computed(() => rounds(props.run, now.value).flatMap((r) => r.steps));
const current = computed(() => steps.value.find((s) => s.status === 'running'));
const command = computed(() => (current.value && props.run.step ? commandOf(props.run.step) : null));
// A halted factory parks its runs: the running step waits.
const parked = computed(() => store.halted);
const bar = (s: ShownStep) => (s.status === 'failed' ? 'x' : s.status === 'running' ? (parked.value ? 'w' : 'r') : s.status === 'next' ? 'n' : '');
</script>

<template>
  <BaseCard
    as="RouterLink"
    :to="link(repos.pathTo('run', run.issue, run.target))"
    :class="['pcard', !parked && 'alive']"
  >
    <div class="row">
      <RepoTag :target="run.target" />
      <IssueTag :issue="run.issue" />
      <span
        class="title ell"
        data-title
      >{{ run.title }}</span>
      <AppIcon
        name="chevR"
        class="chev"
      />
    </div>
    <div
      class="ministrip"
      aria-hidden="true"
    >
      <span
        v-for="(s, i) in steps"
        :key="i"
        :class="bar(s)"
      />
    </div>
    <div class="row sub">
      <BaseChip title="The stage this run is in">
        {{ run.stage }}
      </BaseChip>
      <span
        v-if="current"
        :class="['cur', parked && 'parked']"
      >{{ parked ? '⏸' : '▶' }} {{ current.name }}</span>
      <span class="grow" />
      <span class="mono faint">{{ ago(run.startedAt, now) }}</span>
    </div>
    <div v-if="command">
      <div
        v-if="command.title"
        class="what"
        data-step-title
      >
        {{ command.title }}
      </div>
      <div
        class="mono dim cmd"
        data-step
        v-text="closedLines(command.command, 2)"
      />
    </div>
  </BaseCard>
</template>

<style scoped>
.pcard{padding:.85rem;display:flex;flex-direction:column;gap:.5rem;text-decoration:none;color:inherit}
.pcard.alive{box-shadow:var(--glow)}
.row{display:flex;gap:.5rem;align-items:center;min-width:0}
.title{font-weight:600;flex:1}
.ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.what{font-weight:500;overflow-wrap:anywhere}
.cmd{font-size:var(--t-sm);line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
.chev{color:var(--text-3);flex:none}
.sub{font-size:var(--t-sm)}
.cur{color:var(--run);font-weight:600;white-space:nowrap}.cur.parked{color:var(--wait)}
.grow{flex:1}
.ministrip{display:flex;align-items:center;gap:3px}
.ministrip span{height:.4rem;flex:1;border-radius:2px;background:var(--done)}
.ministrip .x{background:var(--fail)}.ministrip .r{background:var(--run);animation:pulse var(--d-pulse) ease-in-out infinite}.ministrip .n{background:var(--line-2)}.ministrip .w{background:var(--wait)}
</style>
