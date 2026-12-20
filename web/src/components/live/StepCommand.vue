<!-- prototype: cmdH -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { closedLines, commandOf } from '../../model/activity';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';

// `text`: the step as the factory logs it. `shell`: a command the factory runs itself, shown with a "$".
const props = withDefaults(defineProps<{ text: string; shell?: boolean }>(), { shell: false });

const current = computed(() => {
  const { title, command } = commandOf(props.text);
  return { title, command: props.shell ? `$ ${command}` : command };
});
/** The command the reader opened: it stays when the run moves on, until it is closed. */
const opened = ref<{ title: string; command: string } | null>(null);
const shown = computed(() => opened.value ?? current.value);
const lines = computed(() => shown.value.command.split('\n'));
const closed = computed(() => closedLines(shown.value.command, 3));

// The box cuts what wraps onto more than 3 lines: only the browser knows when, and the width may change.
const box = ref<HTMLElement | null>(null);
const cut = ref(false);
function measure() {
  if (box.value) cut.value = box.value.scrollHeight > box.value.clientHeight + 1;
}
const resized = new ResizeObserver(measure);
watch(box, (el) => {
  resized.disconnect();
  if (el) resized.observe(el);
}, { flush: 'post', immediate: true });
watch([box, closed], measure, { flush: 'post' });
onBeforeUnmount(() => resized.disconnect());

const more = computed(() => cut.value || closed.value !== shown.value.command);
const label = computed(() => (opened.value ? 'Show less' : lines.value.length > 1 ? `Show all ${lines.value.length} lines` : 'Show full command'));
const toggle = () => { opened.value = opened.value ? null : current.value; };
</script>

<template>
  <div class="sc">
    <div
      v-if="shown.title"
      class="sc-title"
      data-title
    >
      {{ shown.title }}
    </div>
    <ol
      v-if="opened"
      class="mono code"
      tabindex="0"
      aria-label="Full command"
    >
      <li
        v-for="(l, i) in lines"
        :key="i"
        v-text="l"
      />
    </ol>
    <div
      v-else
      ref="box"
      class="mono dim cmd"
      :title="shown.command"
      v-text="closed"
    />
    <BaseButton
      v-if="opened || more"
      size="sm"
      class="more"
      :aria-expanded="opened !== null"
      @click="toggle"
    >
      <AppIcon
        name="chevD"
        :class="opened && 'up'"
      />{{ label }}
    </BaseButton>
  </div>
</template>

<style scoped>
.sc{display:flex;flex-direction:column;align-items:flex-start;gap:.35rem;min-width:0}
.sc-title{font-size:var(--t-md);font-weight:500;overflow-wrap:anywhere}
.cmd{font-size:var(--t-sm);line-height:1.5;max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden}
.code{list-style:none;counter-reset:line;margin:.2rem 0 0;padding:.6rem 0;width:100%;max-height:14rem;overflow:auto;font-size:var(--t-sm);line-height:1.5;color:var(--text-2);background:var(--bg);border:1px solid var(--line-2);border-radius:var(--r-md)}
.code li{counter-increment:line;display:block;width:max-content;min-height:1.5em;padding-right:.8rem;white-space:pre}
.code li::before{content:counter(line);display:inline-block;width:2rem;margin-right:.8rem;text-align:right;color:var(--text-3)}
.sc .more{margin-top:.2rem;background:transparent;border-color:color-mix(in srgb,var(--run) 35%,transparent);color:var(--run)}
.sc .more:hover{background:var(--run-bg)}
.up{transform:rotate(180deg)}
</style>
