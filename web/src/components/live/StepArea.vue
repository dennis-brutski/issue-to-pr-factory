<!-- prototype: stepAreaH -->
<script setup lang="ts">
import { computed, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import StatusDot from '../base/StatusDot.vue';
import { runningEntry, sameStep, stepText, toolOf } from '../../model/activity';
import { duration } from '../../model/format';
import type { Activity, Run } from '../../types';
import { TOOL_ICON, TOOL_NAME } from './tools';

// `picked`: the step the reader chose, null while the area follows the running step. `phone`: the newer count goes
// into the meta line, so the title is not cut.
const props = withDefaults(defineProps<{ run: Run; picked: Activity | null; phone?: boolean }>(), { phone: false });
const emit = defineEmits<{ 'update:picked': [step: Activity | null] }>();

/** The run's steps: its activity, and the running step when the activity has not got it yet. */
const all = computed(() => {
  const now = runningEntry(props.run);
  const list = props.run.activity;
  return now && !sameStep(now, list.at(-1) ?? null) ? [...list, now] : list;
});
/** The steps the area can show. Thinking is left out, so the step before it stays on screen. */
const entries = computed(() => all.value.filter((e) => toolOf(e).tool !== 'thinking'));
const pickedAt = computed(() => (props.picked ? entries.value.findIndex((e) => sameStep(e, props.picked)) : -1));
// A picked step the area cannot show (dropped out of the last 50, or thinking) lets it follow again.
watch([() => props.picked, pickedAt], ([, i]) => {
  if (props.picked && i < 0) emit('update:picked', null);
}, { immediate: true });

const following = computed(() => pickedAt.value < 0);
const index = computed(() => (following.value ? (runningEntry(props.run) ? entries.value.length - 1 : -1) : pickedAt.value));
const shown = computed(() => (index.value < 0 ? null : entries.value[index.value]));
const text = computed(() => (shown.value ? stepText(shown.value) : null));
const newer = computed(() => entries.value.length - 1 - index.value);

const meta = computed(() => {
  const t = text.value;
  if (!t || !shown.value) return '';
  // A step lasts until the next step, thinking and the running step included.
  const at = all.value.findIndex((e) => sameStep(e, shown.value));
  const next = at < 0 ? undefined : all.value[at + 1];
  const n = t.lines.length;
  return [
    TOOL_NAME[t.tool], `${n} line${n === 1 ? '' : 's'}`, next && duration((next.at - shown.value.at) / 1000), `step ${index.value + 1}`,
    props.phone && !following.value && `${newer.value} newer`,
  ].filter(Boolean).join(' · ');
});

/** Keeps the area on the step it shows, as the reader reads it. */
function stay() {
  if (following.value && shown.value) emit('update:picked', shown.value);
}
const follow = () => emit('update:picked', null);
</script>

<template>
  <section
    v-if="shown && text"
    :class="['sa', following && 'following']"
    aria-label="Step"
    @keydown.esc="follow"
  >
    <div class="sa-h">
      <AppIcon
        :name="TOOL_ICON[text.tool]"
        class="sa-i"
      />
      <div class="sa-t">
        <div
          class="sa-title"
          data-title
        >
          {{ text.title || text.lines[0] }}
        </div>
        <div
          class="mono faint sa-meta"
          data-meta
        >
          {{ meta }}
        </div>
      </div>
      <span
        v-if="following"
        class="sa-follow"
        data-follow
      ><StatusDot tone="run" />Following now</span>
      <template v-else>
        <span
          v-if="!phone"
          class="dim sa-newer"
          data-newer
        >{{ newer }} newer step{{ newer === 1 ? '' : 's' }}</span>
        <BaseButton
          class="sa-back"
          @click="follow"
        >
          <AppIcon name="chevD" />Back to now
        </BaseButton>
      </template>
    </div>
    <ol
      class="mono code sa-b"
      tabindex="0"
      aria-label="Full text of the step"
      @pointerdown="stay"
      @wheel.passive="stay"
      @touchstart.passive="stay"
      @keydown="(e: KeyboardEvent) => e.key !== 'Escape' && e.key !== 'Tab' && stay()"
    >
      <li
        v-for="(l, i) in text.lines"
        :key="i"
        v-text="l"
      />
    </ol>
  </section>
</template>

<style scoped>
.sa{height:var(--step-area,220px);flex:none;display:flex;flex-direction:column;min-width:0;border:1px solid var(--line-2);border-radius:var(--r-md);background:var(--bg);overflow:hidden}
.sa.following{border-color:color-mix(in srgb,var(--run) 45%,transparent)}
.sa-h{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .65rem;padding:.5rem .75rem;border-bottom:1px solid var(--line);background:var(--surface);flex:none;min-width:0}
.sa-i{color:var(--text-3);flex:none}
.sa-t{flex:1 1 12rem;min-width:0}
.sa-title{font-size:var(--t-md);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-meta{font-size:var(--t-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-follow{display:inline-flex;align-items:center;gap:.4rem;font-size:var(--t-sm);color:var(--run);white-space:nowrap;flex:none}
.sa-newer{font-size:var(--t-sm);white-space:nowrap;flex:none}
.sa .sa-back{flex:none;background:transparent;border-color:color-mix(in srgb,var(--run) 35%,transparent);color:var(--run)}
.sa .sa-back:hover{background:var(--run-bg)}
.code{list-style:none;counter-reset:line;margin:0;padding:.5rem 0;flex:1;min-height:0;overflow:auto;font-size:var(--t-sm);line-height:1.5;color:var(--text-2)}
.code li{counter-increment:line;display:block;width:max-content;min-width:100%;min-height:1.5em;padding-right:.8rem;white-space:pre}
.code li::before{content:counter(line);display:inline-block;width:2rem;margin-right:.8rem;text-align:right;color:var(--text-3)}
</style>
