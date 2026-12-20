<!-- prototype: feedRowH, feedH, paintFeed -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseChip from '../base/BaseChip.vue';
import type { IconName } from '../base/icons';
import { useNow } from '../../composables/useNow';
import { type Tool, toolOf } from '../../model/activity';
import { clock, duration, sessionTitle } from '../../model/format';
import type { Activity } from '../../types';

const props = withDefaults(defineProps<{ activity: Activity[]; limit?: number; running?: boolean }>(), { limit: 0, running: false });

const now = useNow();

const ICON: Record<Tool, IconName> = { Read: 'Read', Bash: 'Bash', Edit: 'Edit', thinking: 'agent', factory: 'factory', other: 'agent' };
const NAME: Record<Tool, string> = { Read: 'Read', Bash: 'Bash', Edit: 'Edit', thinking: 'thinking', factory: '', other: '' };

/** Each line with its tool, and how long it took: until the next line, or until now for the running last line. */
const rows = computed(() => {
  const all = props.activity.map((a, i) => {
    const { tool, arg: text } = toolOf(a);
    const arg = text === NAME[tool] ? '' : text; // "thinking" is all a thinking line says
    const next = props.activity[i + 1];
    const live = !next && props.running;
    const time = live ? clock((now.value - a.at) / 1000) : next ? duration((next.at - a.at) / 1000) : '';
    return { a, tool, arg, live, time, key: i };
  });
  return props.limit ? all.slice(-props.limit) : all;
});

// The list sticks to its newest line, unless the pointer or the focus is on it.
const list = ref<HTMLElement | null>(null);
const hovered = ref(false);
const focused = ref(false);
function toBottom() {
  if (list.value && !hovered.value && !focused.value) list.value.scrollTop = list.value.scrollHeight;
}
watch(() => props.activity, toBottom, { flush: 'post' });
onMounted(toBottom);
</script>

<template>
  <ol
    ref="list"
    class="feed"
    tabindex="0"
    aria-label="Activity steps"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
    @focusin="focused = true"
    @focusout="focused = false"
  >
    <li
      v-for="r in rows"
      :key="r.key"
      :class="['fr', r.live && 'fr-run']"
    >
      <span class="fr-st">
        <span
          v-if="r.live"
          class="live"
        />
        <AppIcon
          v-else
          name="check"
        />
      </span>
      <span><BaseChip
        :kind="r.a.session === 'factory' ? 'factory' : 'default'"
        :title="sessionTitle(r.a.session)"
      >{{ r.a.session }}</BaseChip></span>
      <span class="fr-tool"><AppIcon :name="ICON[r.tool]" /></span>
      <span class="fr-name">{{ NAME[r.tool] }}</span>
      <span
        class="mono fr-arg"
        :title="r.arg || undefined"
      >{{ r.arg }}</span>
      <span class="mono fr-dur">{{ r.time }}</span>
    </li>
    <li
      v-if="!rows.length"
      class="fr faint empty"
    >
      No steps yet.
    </li>
  </ol>
</template>

<style scoped>
.feed{list-style:none;margin:0;padding:.3rem 0;overflow:auto;flex:1;min-height:0}
.fr{display:grid;grid-template-columns:1rem 5rem 1rem 4rem minmax(0,1fr) auto;align-items:baseline;gap:.6rem;padding:.34rem 1rem;font-size:var(--t-sm)}
.fr:hover{background:var(--surface-2)}
.fr.empty{display:block}
.fr-st,.fr-tool{height:1lh;align-self:start}
.fr-st{display:grid;place-items:center;color:var(--done)}
.fr-tool{color:var(--text-2);display:grid;place-items:center}
.fr-name{font-weight:500}
.fr-arg{color:var(--text-2);min-width:0;overflow-wrap:anywhere}
.fr-dur{color:var(--text-3);font-size:var(--t-xs);text-align:right}
.fr-run{background:var(--run-bg)}.fr-run .fr-dur,.fr-run .fr-st{color:var(--run)}
.live{width:.6rem;height:.6rem;border-radius:50%;background:var(--run);animation:pulse var(--d-pulse) ease-in-out infinite;display:inline-block;flex:none}
</style>
