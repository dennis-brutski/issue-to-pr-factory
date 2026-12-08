<!-- prototype: railH (while connecting, placeholder rows; Queued) -->
<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import IssueTag from '../base/IssueTag.vue';
import StatusDot from '../base/StatusDot.vue';
import { useNow } from '../../composables/useNow';
import { useShownRun } from '../../composables/useShownRun';
import { ago } from '../../model/format';
import { queuedWait } from '../../model/inbox';
import { useCockpitStore } from '../../stores/cockpit';
import { useInboxStore } from '../../stores/inbox';
import type { Run } from '../../types';
import NavLinks from './NavLinks.vue';

const store = useCockpitStore();
const inbox = useInboxStore();
const now = useNow();
const route = useRoute();
const shown = useShownRun();
// On Live, the run the screen shows is the active row.
const activeIssue = computed(() => (route.name === 'live' ? shown.value?.issue : undefined));

const endTime = (r: Run) => r.endedAt ?? r.startedAt;
const running = computed(() => store.runningOldestFirst);
const newest = (keep: (r: Run) => boolean) => store.ended.filter(keep).sort((a, b) => endTime(b) - endTime(a)).slice(0, 3);
// A parked or failed run is not finished, so it gets its own list.
const endedSections = computed(() => [
  { key: 'stopped', label: 'Stopped', runs: newest((r) => r.status !== 'done') },
  { key: 'finished', label: 'Finished', runs: newest((r) => r.status === 'done') },
]);
// While connecting: Running gets two placeholder rows, Queued one, each with its title's width in percent.
const SKELETON = [{ label: 'Running', widths: [80, 60] }, { label: 'Queued', widths: [60] }];
// Until the inbox is read, nobody knows what is queued: the count shows a dash and no "empty" line.
const known = computed(() => inbox.inbox !== null);
const tones = { running: 'run', done: 'done', parked: 'wait', failed: 'fail' } as const;
// A stopped run whose issue is queued again was answered: it no longer waits for the owner.
const answered = (r: Run) => r.status !== 'done' && inbox.queuedAs(r.issue) !== undefined;
</script>

<template>
  <nav
    class="rail"
    aria-label="Runs and pages"
  >
    <div
      v-if="!store.state"
      class="rail-runs"
      aria-hidden="true"
    >
      <section
        v-for="s in SKELETON"
        :key="s.label"
      >
        <div class="rail-h">
          <span class="lbl">{{ s.label }}</span>
        </div>
        <div
          v-for="(w, i) in s.widths"
          :key="i"
          class="rrow still"
        >
          <span class="sk sk-dot" />
          <div class="sk-b">
            <span
              class="sk sk-t"
              :style="{ width: `${w}%` }"
            /><span
              class="sk q"
              style="width:45%"
            />
          </div>
        </div>
      </section>
    </div>
    <div
      v-else
      class="rail-runs"
    >
      <section data-section="running">
        <div class="rail-h">
          <span class="lbl">Running</span><span class="mono faint count">{{ running.length }}</span>
        </div>
        <RouterLink
          v-for="r in running"
          :key="r.issue"
          class="rrow"
          :class="{ active: r.issue === activeIssue }"
          :to="{ path: '/live', query: { run: String(r.issue) } }"
          :title="`Show #${r.issue} on Live`"
        >
          <StatusDot tone="run" />
          <div class="rr-b">
            <div class="rr-t">
              <IssueTag :issue="r.issue" /><span class="rr-title">{{ r.title }}</span>
            </div>
            <div class="rr-meta">
              <span class="mono dim">{{ r.stage }}</span><template v-if="r.step">
                · {{ r.step }}
              </template>
            </div>
          </div>
          <span
            class="mono faint when"
            data-ago
            title="How long ago the run started"
          >{{ ago(r.startedAt, now) }}</span>
        </RouterLink>
        <div
          v-if="!running.length"
          class="faint none"
        >
          none
        </div>
      </section>
      <section data-section="queued">
        <div class="rail-h">
          <span class="lbl">Queued</span><span class="mono faint count">{{ known ? inbox.queued.length : '—' }}</span>
        </div>
        <a
          v-for="q in inbox.queued"
          :key="q.number"
          class="rrow"
          :href="q.url"
          target="_blank"
          rel="noopener"
          :title="`Open #${q.number} on GitHub`"
        >
          <StatusDot tone="idle" />
          <div class="rr-b">
            <div class="rr-t">
              <IssueTag :issue="q.number" /><span class="rr-title">{{ q.title }}</span>
            </div>
            <div class="rr-meta wait">{{ queuedWait(q) }}</div>
          </div>
        </a>
        <div
          v-if="known && !inbox.queued.length"
          class="faint none"
        >
          empty
        </div>
      </section>
      <section
        v-for="s in endedSections"
        :key="s.key"
        :data-section="s.key"
      >
        <div class="rail-h">
          <span class="lbl">{{ s.label }}</span>
        </div>
        <RouterLink
          v-for="r in s.runs"
          :key="r.issue"
          class="rrow ended"
          :to="`/history/${r.issue}`"
          :title="`Open the history of #${r.issue}`"
        >
          <StatusDot :tone="answered(r) ? 'idle' : tones[r.status]" />
          <div class="rr-b">
            <div class="rr-t">
              <IssueTag :issue="r.issue" /><span class="rr-title dim">{{ r.title }}</span>
            </div>
            <div
              v-if="answered(r)"
              class="rr-meta"
              title="Answered: runs again when a slot is free"
            >
              <span class="mono dim">{{ r.stage }}</span> · answered · queued
            </div>
            <div
              v-else
              class="rr-meta"
            >
              <span class="mono dim">{{ r.stage }}</span><template v-if="r.end">
                · {{ r.end }}
              </template>
            </div>
          </div>
          <span
            class="mono faint when"
            title="How long ago the run ended"
          >{{ ago(endTime(r), now) }}</span>
        </RouterLink>
        <div
          v-if="!s.runs.length"
          class="faint none"
        >
          none
        </div>
      </section>
    </div>
    <NavLinks :waiting="inbox.count" />
  </nav>
</template>

<style scoped>
.rail{width:17rem;flex:none;display:flex;flex-direction:column;border-right:1px solid var(--line);background:var(--bg-2);min-height:0}
.rail-runs{flex:1;overflow:auto;padding:.75rem .5rem;display:flex;flex-direction:column;gap:1rem;scrollbar-width:thin}
.rail-h{display:flex;justify-content:space-between;align-items:center;padding:0 .5rem .3rem}
.count{font-size:var(--t-xs)}
.none{font-size:var(--t-xs);padding:0 .5rem}
.rrow{display:flex;align-items:flex-start;gap:.6rem;padding:.5rem;border-radius:var(--r-md);text-decoration:none;color:inherit;border:1px solid transparent;width:100%;background:transparent;text-align:left;cursor:pointer}
.rrow:hover{background:var(--surface-2)}
.rrow.active{background:var(--surface);border-color:var(--line-2);box-shadow:var(--shadow)}
.rrow.ended{opacity:.85}
.rrow .dot{margin-top:.45rem}
.rr-b{min-width:0;flex:1}
.rr-t{display:flex;gap:.4rem;align-items:baseline;min-width:0}
.rr-title{font-size:var(--t-sm);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.rr-meta{font-size:var(--t-xs);color:var(--text-3);margin-top:.1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rr-meta.wait{color:var(--wait)}
.when{font-size:var(--t-xs);padding-top:.15rem}
.rrow.still{cursor:default}.rrow.still:hover{background:transparent}
.rail .sk{background:var(--line-2)}
.sk-dot{width:.5rem;height:.5rem;border-radius:50%;margin-top:.45rem}
.sk-b{flex:1;display:flex;flex-direction:column;gap:.45rem;padding-top:.2rem}
</style>
