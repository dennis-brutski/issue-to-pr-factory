<!-- prototype: feedRowH, feedH, paintFeed -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseChip from '../base/BaseChip.vue';
import { useNow } from '../../composables/useNow';
import { commandOf, sameStep, toolOf } from '../../model/activity';
import { clock, duration, sessionTitle } from '../../model/format';
import type { Activity } from '../../types';
import { TOOL_ICON, TOOL_NAME } from './tools';

// `chips`: each row says which session logged it. `picked`: the step the step area stays on; null while it follows the running step.
// `pickable`: a step area is shown, so a row is a button that picks its step; without one, rows are plain and none is marked.
const props = withDefaults(defineProps<{ activity: Activity[]; limit?: number; running?: boolean; chips?: boolean; picked?: Activity | null; pickable?: boolean }>(), {
  limit: 0, running: false, chips: true, picked: null, pickable: true,
});
defineEmits<{ pick: [step: Activity] }>();

const now = useNow();


/** Each line with its tool, what it does and a command's first line, and how long it took: until the next line, or until now for the running last line. */
const rows = computed(() => {
  // With none picked, the marked row is the one the step area follows: the last that is not thinking.
  const followed = props.running ? props.activity.findLastIndex((a) => toolOf(a).tool !== 'thinking') : -1;
  const all = props.activity.map((a, i) => {
    const { tool, arg } = toolOf(a);
    const { title, command } = tool === 'Bash' ? commandOf(a.text) : { title: arg, command: '' };
    const next = props.activity[i + 1];
    const live = !next && props.running;
    const time = live ? clock((now.value - a.at) / 1000) : next ? duration((next.at - a.at) / 1000) : '';
    // Thinking is not a step the area shows, so its row picks nothing.
    const pick = props.pickable && tool !== 'thinking';
    const on = pick && (props.picked ? sameStep(a, props.picked) : i === followed);
    return { a, tool, pick, title, command: command.split('\n')[0], full: tool === 'Bash' && title ? `${title}\n${command}` : command || title, live, on, time, key: i };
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
    >
      <component
        :is="r.pick ? 'button' : 'div'"
        :type="r.pick ? 'button' : undefined"
        :class="['fr', chips && 'chips', r.live && 'fr-run', r.on && 'fr-on']"
        :aria-pressed="r.pick ? r.on : undefined"
        @click="r.pick && $emit('pick', r.a)"
      >
        <span
          class="fr-tool"
          role="img"
          :aria-label="TOOL_NAME[r.tool]"
          :title="TOOL_NAME[r.tool]"
        >
          <span
            v-if="r.live"
            class="live"
          />
          <AppIcon
            v-else
            :name="TOOL_ICON[r.tool]"
          />
        </span>
        <span v-if="chips"><BaseChip
          :kind="r.a.session === 'factory' ? 'factory' : 'default'"
          :title="sessionTitle(r.a.session)"
        >{{ r.a.session }}</BaseChip></span>
        <span
          class="fr-arg"
          :title="r.full"
        ><span
          v-if="r.title"
          class="fr-title"
        >{{ r.title }}</span><span
          v-if="r.command"
          class="mono fr-cmd"
        >{{ r.command }}</span></span>
        <span class="mono fr-dur">{{ r.time }}</span>
      </component>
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
.fr{display:grid;grid-template-columns:1rem minmax(0,1fr) auto;align-items:baseline;gap:.6rem;padding:.34rem 1rem;font-size:var(--t-sm)}
button.fr{width:100%;margin:0;border:0;background:none;color:inherit;font:inherit;font-size:var(--t-sm);text-align:left;cursor:pointer}
button.fr:focus-visible{outline:2px solid var(--run);outline-offset:-2px}
.fr.chips{grid-template-columns:1rem 5rem minmax(0,1fr) auto}
button.fr:hover{background:var(--surface-2)}
.fr.empty{display:block}
.fr-tool{height:1lh;align-self:start;display:grid;place-items:center;color:var(--text-3)}
.fr-arg{color:var(--text-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fr-cmd{color:var(--text-3)}.fr-title+.fr-cmd{margin-left:.6rem}
.fr-dur{color:var(--text-3);font-size:var(--t-xs);text-align:right}
.fr-on{background:var(--surface-2);box-shadow:inset 3px 0 0 var(--run)}.fr-on .fr-title{color:var(--text)}
.fr-run{background:var(--run-bg)}.fr-run .fr-dur{color:var(--run)}.fr-run .fr-title{color:var(--text)}
.live{width:.6rem;height:.6rem;border-radius:50%;background:var(--run);animation:pulse var(--d-pulse) ease-in-out infinite;display:inline-block;flex:none}
</style>
