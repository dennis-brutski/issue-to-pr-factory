<!-- prototype: liveWideH, liveConnectingH (Running and Waits for you; at 3200 px the last 30 days under Running, the inbox beside).
     Next up (the queue, before Waits for you) is not in the prototype. -->
<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue';
import { stats as readStats } from '../api';
import IssueTag from '../components/base/IssueTag.vue';
import InboxCard from '../components/inbox/InboxCard.vue';
import InboxEmpty from '../components/inbox/InboxEmpty.vue';
import InboxError from '../components/inbox/InboxError.vue';
import InboxSkeleton from '../components/inbox/InboxSkeleton.vue';
import LiveConnecting from '../components/live/LiveConnecting.vue';
import LiveEmpty from '../components/live/LiveEmpty.vue';
import RunCard from '../components/live/RunCard.vue';
import CostChart from '../components/stats/CostChart.vue';
import PrChart from '../components/stats/PrChart.vue';
import StatsTiles from '../components/stats/StatsTiles.vue';
import { useMedia } from '../composables/useMedia';
import { queuedWait } from '../model/inbox';
import { useCockpitStore } from '../stores/cockpit';
import { useInboxStore } from '../stores/inbox';
import { useSettingsStore } from '../stores/settings';
import type { Stats } from '../types';

const store = useCockpitStore();
const runs = computed(() => store.runningOldestFirst);
const inbox = useInboxStore();
// The idle limit under each card's "Since last step" comes from the settings.
const settings = useSettingsStore();
if (!settings.settings) void settings.load();

// Only a 4K screen has room for the last 30 days. They are read once it is that wide, then again every 5 minutes (the
// server caches them that long), as the screen stays open for days. Until a read works they are left out; a later
// failed read keeps the last ones.
const REREAD_MS = 5 * 60_000;
const big = useMedia('(min-width: 3200px)');
const stats = shallowRef<Stats | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;

async function read() {
  const r = await readStats(30);
  if (r.ok && big.value) stats.value = r.answer;
}

function stop() {
  clearInterval(timer);
  timer = undefined;
}

watch(big, (isBig) => {
  stop();
  if (!isBig) return;
  void read();
  timer = setInterval(() => void read(), REREAD_MS);
}, { immediate: true });
onUnmounted(stop);
</script>

<template>
  <LiveConnecting
    v-if="!store.state"
    :since="store.frozenAt"
  />
  <div
    v-else
    class="cols"
  >
    <div class="col">
      <section aria-label="Running">
        <div class="sec-h">
          <h2>Running</h2>
          <span class="faint mono n">{{ runs.length }} running</span>
        </div>
        <div
          v-if="runs.length"
          class="runs"
        >
          <RunCard
            v-for="run in runs"
            :key="run.issue"
            :run="run"
          />
        </div>
        <LiveEmpty v-else />
      </section>
      <section
        v-if="big && stats"
        aria-label="Last 30 days"
      >
        <div class="sec-h">
          <h2>Last 30 days</h2>
          <RouterLink
            to="/stats"
            class="faint all"
          >
            all stats
          </RouterLink>
        </div>
        <StatsTiles :stats="stats" />
        <div class="grid6">
          <PrChart
            class="s3"
            :stats="stats"
          />
          <CostChart
            class="s3"
            :stats="stats"
          />
        </div>
      </section>
    </div>
    <div class="side">
      <section
        v-if="inbox.queued.length"
        aria-label="Next up"
      >
        <div class="sec-h">
          <h2>Next up</h2>
          <span class="faint mono n">{{ inbox.queued.length }}</span>
        </div>
        <ol class="queue">
          <li
            v-for="q in inbox.queued"
            :key="q.number"
          >
            <a
              class="qrow"
              :href="q.url"
              target="_blank"
              rel="noopener"
              :title="`Open #${q.number} on GitHub`"
            >
              <IssueTag :issue="q.number" /><span class="q-title">{{ q.title }}</span>
              <span class="mono dim q-stage">{{ q.stage }}</span>
              <span class="q-wait">{{ queuedWait(q) }}</span>
            </a>
          </li>
        </ol>
      </section>
      <section
        class="waits"
        aria-label="Waits for you"
      >
        <div class="sec-h">
          <h2>Waits for you</h2>
          <span
            v-if="inbox.inbox"
            class="badge"
          >{{ inbox.count }}</span>
        </div>
        <InboxSkeleton
          v-if="inbox.loading"
          :cards="1"
        />
        <InboxError
          v-else-if="inbox.unread"
          :error="inbox.error ?? ''"
        />
        <div
          v-else-if="inbox.count"
          class="icols"
        >
          <InboxCard
            v-for="entry in inbox.items"
            :key="`${entry.kind}-${entry.item.number}`"
            :entry="entry"
            compact
          />
        </div>
        <InboxEmpty v-else />
      </section>
    </div>
  </div>
</template>

<style scoped>
.col{display:grid;gap:1.5rem;min-width:0}
.sec-h{display:flex;align-items:baseline;gap:.75rem;margin-bottom:.6rem}
.sec-h h2{margin:0;font-size:var(--t-lg);font-weight:600}
.n{font-size:var(--t-sm)}
.all{font-size:var(--t-sm)}
/* A card keeps its share of the width however many run: a half, and a third on a 4K screen. */
.runs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.25rem}
@media (min-width:3200px){.runs{grid-template-columns:repeat(3,minmax(0,1fr))}}
.cols{display:grid;gap:1.5rem;align-items:start}
.cols>*{min-width:0}
.badge{min-width:1.25rem;height:1.25rem;padding:0 .35rem;border-radius:999px;background:var(--wait);color:var(--on-wait);font-size:var(--t-xs);font-weight:700;display:inline-grid;place-items:center}
.icols{display:grid;grid-template-columns:repeat(auto-fill,minmax(24rem,1fr));gap:1rem;align-items:start}
/* On a 4K screen the inbox is a column beside the runs and the last 30 days (prototype: big). */
@media (min-width:3200px){.cols{grid-template-columns:minmax(0,1fr) 28rem}.icols{grid-template-columns:1fr}}
.side{display:grid;gap:1.5rem;min-width:0}
.queue{list-style:none;margin:0;padding:0;display:grid;gap:.25rem}
.qrow{display:flex;align-items:baseline;gap:.6rem;padding:.4rem .6rem;border-radius:var(--r-md);text-decoration:none;color:inherit;min-width:0}
.qrow:hover{background:var(--surface-2)}
.q-title{font-size:var(--t-sm);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.q-stage,.q-wait{font-size:var(--t-xs);white-space:nowrap}
.q-wait{color:var(--wait)}
.grid6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:1rem;margin-top:1rem}
.s3{grid-column:span 3}
</style>
