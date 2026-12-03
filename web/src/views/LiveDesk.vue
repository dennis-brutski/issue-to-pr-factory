<!-- prototype: liveDeskH, emptyLiveH, idleH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../components/base/AppIcon.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseChip from '../components/base/BaseChip.vue';
import IssueTag from '../components/base/IssueTag.vue';
import StatusDot from '../components/base/StatusDot.vue';
import ActivityFeed from '../components/live/ActivityFeed.vue';
import NowReadout from '../components/live/NowReadout.vue';
import RunPipeline from '../components/live/RunPipeline.vue';
import UsageCard from '../components/live/UsageCard.vue';
import { useNow } from '../composables/useNow';
import { useShownRun } from '../composables/useShownRun';
import { clock } from '../model/format';
import { useCockpitStore } from '../stores/cockpit';
import { useSettingsStore } from '../stores/settings';

const store = useCockpitStore();
const now = useNow();
const run = useShownRun();
const since = (ms: number) => clock((now.value - ms) / 1000);
const live = computed(() => store.connection === 'live');

// The idle limit comes from the settings; without them "Since last step" shows the time only.
const settings = useSettingsStore();
if (!settings.settings) void settings.load();
const idleLimit = computed(() => (settings.idleMin === null ? null : clock(settings.idleMin * 60)));
// How much of the idle limit has passed, in whole percent up to 100; past 80 the gauge warns.
const idlePercent = computed(() => {
  if (!run.value || settings.idleMin === null) return 0;
  const passed = (now.value - (run.value.lastStepAt ?? run.value.startedAt)) / (settings.idleMin * 60_000);
  return Math.round(Math.min(100, Math.max(0, passed * 100)));
});
</script>

<template>
  <BaseCard
    v-if="!run"
    class="empty"
  >
    <div class="em-i">
      <AppIcon name="tag" />
    </div>
    <b>Nothing to do.</b>
    <span class="dim">Label an issue <span class="mono hint">agent:implement</span> to start.</span>
  </BaseCard>
  <template v-else>
    <div class="head">
      <div class="title-row">
        <IssueTag
          :issue="run.issue"
          big
        />
        <h1
          class="h1 ell"
          :title="run.title ?? ''"
        >
          {{ run.title }}
        </h1>
      </div>
      <div class="meta">
        <BaseChip kind="running">
          {{ run.stage }}
        </BaseChip>
        <span class="branch"><AppIcon name="branch" /><span class="mono ell">factory/issue-{{ run.issue }}</span></span>
        <a
          :href="`https://github.com/${store.state?.repo}/issues/${run.issue}`"
          target="_blank"
          rel="noopener"
        >Issue<AppIcon name="open" /></a>
      </div>
    </div>
    <BaseCard aria-label="Run pipeline">
      <div class="hero-h">
        <span class="grow" />
        <div>
          <div class="lbl">
            Elapsed
          </div>
          <div
            class="big mono"
            data-elapsed
          >
            {{ since(run.startedAt) }}
          </div>
        </div>
        <div class="idle-box">
          <div class="lbl">
            Since last step
          </div>
          <div class="idle-row">
            <span
              class="idle mono"
              data-idle
            >{{ since(run.lastStepAt ?? run.startedAt) }}</span>
            <span
              v-if="idleLimit"
              class="mono faint limit"
              data-idle-limit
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
      </div>
      <div class="hero-b">
        <RunPipeline :run="run" />
        <NowReadout :run="run" />
      </div>
    </BaseCard>
    <div class="bottom">
      <BaseCard
        class="activity"
        aria-label="Activity"
      >
        <div class="card-h">
          <h2 class="h2">
            Activity
          </h2>
          <BaseChip v-if="run.session">
            {{ run.session }}
          </BaseChip>
          <span class="grow" />
          <span class="faint state"><StatusDot :tone="live ? 'run' : 'idle'" />{{ live ? 'live · pauses on hover' : 'not live' }}</span>
        </div>
        <ActivityFeed
          :activity="run.activity"
          :running="run.status === 'running'"
        />
      </BaseCard>
      <UsageCard :run="run" />
    </div>
  </template>
</template>

<style scoped>
.empty{padding:2.5rem 1.5rem;display:flex;flex-direction:column;align-items:center;gap:.6rem;text-align:center}
.em-i{width:3rem;height:3rem;border-radius:50%;display:grid;place-items:center;border:1px dashed var(--line-2);color:var(--text-3);font-size:1.3rem}
.hint{color:var(--text)}
.head{min-width:0}
.title-row{display:flex;align-items:center;gap:.6rem;min-width:0}
.h1{margin:0;font-size:var(--t-xl);font-weight:600;letter-spacing:-.01em;line-height:1.2}
.ell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.meta{display:flex;align-items:center;gap:.8rem;flex-wrap:wrap;margin-top:.45rem;font-size:var(--t-sm);color:var(--text-2)}
.meta a{color:var(--text-2);text-decoration:none;display:inline-flex;align-items:center;gap:.3rem}.meta a:hover{color:var(--text)}
.branch{display:inline-flex;align-items:center;gap:.35rem;min-width:0}
.hero-h{display:flex;align-items:flex-start;gap:1.75rem;padding:.85rem 1.25rem;border-bottom:1px solid var(--line);flex-wrap:wrap}
.hero-b{display:flex;min-height:0}
.grow{flex:1}
.big{font-size:var(--t-2xl);font-weight:500;line-height:1;letter-spacing:-.02em;margin-top:.3rem}
.idle-box{width:11rem}
.idle-row{display:flex;align-items:baseline;gap:.35rem;margin:.3rem 0 .4rem}
.idle{font-size:var(--t-lg);font-weight:500}
.limit{font-size:var(--t-xs)}
.gauge{height:.35rem;width:100%;border-radius:9px;background:var(--line-2);overflow:hidden}
.gauge>span{display:block;height:100%;background:var(--text-2);min-width:.35rem;border-radius:9px;transition:width .5s}
.gauge.warn>span{background:var(--wait)}
.bottom{display:flex;gap:1rem;flex:1;min-height:15rem}
.activity{flex:1;min-width:0;display:flex;flex-direction:column}
.card-h{display:flex;align-items:center;gap:.6rem;padding:.7rem 1rem;border-bottom:1px solid var(--line);flex-wrap:wrap}
.h2{margin:0;font-size:var(--t-sm);font-weight:600}
.state{font-size:var(--t-xs);display:inline-flex;gap:.3rem;align-items:center}
</style>
