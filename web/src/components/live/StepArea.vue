<!-- prototype: stepAreaH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import StatusDot from '../base/StatusDot.vue';
import type { LiveStep } from '../../composables/useLiveStep';
import { useNow } from '../../composables/useNow';
import { stepText } from '../../model/activity';
import { stepView } from '../../model/factoryStep';
import { duration } from '../../model/format';
import FactoryStep from './FactoryStep.vue';
import { TOOL_ICON, TOOL_NAME } from './tools';

// `step`: which step to show, and whether it follows the run. `phone`: the newer count goes into the meta line, so the title is not cut.
const props = withDefaults(defineProps<{ step: LiveStep; phone?: boolean }>(), { phone: false });

const now = useNow();
const text = computed(() => (props.step.shown ? stepText(props.step.shown) : null));
/** What a factory step with commands or test files runs; null for any other step. */
const view = computed(() => {
  const { shown, took } = props.step;
  return shown?.detail ? stepView(shown.text, shown.detail, now.value, took === null) : null;
});

const meta = computed(() => {
  const t = text.value;
  if (!t) return '';
  const { following, newer, number, took } = props.step;
  const n = t.lines.length;
  return [
    TOOL_NAME[t.tool], t.tool === 'factory' ? view.value?.count : `${n} line${n === 1 ? '' : 's'}`, took !== null && duration(took / 1000), `step ${number}`,
    props.phone && !following && `${newer} newer`,
  ].filter(Boolean).join(' · ');
});
</script>

<template>
  <section
    v-if="text"
    :class="['sa', step.following && 'following']"
    aria-label="Step"
    @keydown.esc="step.follow()"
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
          {{ view?.title || text.title || text.lines[0] }}
        </div>
        <div
          class="mono faint sa-meta"
          data-meta
        >
          {{ meta }}
        </div>
      </div>
      <span
        v-if="step.following"
        class="sa-follow"
        data-follow
      ><StatusDot tone="run" />Following now</span>
      <template v-else>
        <span
          v-if="!phone"
          class="dim sa-newer"
          data-newer
        >{{ step.newer }} newer step{{ step.newer === 1 ? '' : 's' }}</span>
        <BaseButton
          class="sa-back"
          @click="step.follow()"
        >
          <AppIcon name="chevD" />Back to now
        </BaseButton>
      </template>
    </div>
    <component
      :is="text.tool === 'factory' ? 'div' : 'ol'"
      :class="['sa-b', text.tool !== 'factory' && 'mono code']"
      tabindex="0"
      :role="text.tool === 'factory' ? 'group' : undefined"
      :aria-label="text.tool === 'factory' ? 'What the step does' : 'Full text of the step'"
      @pointerdown="step.stay()"
      @wheel.passive="step.stay()"
      @touchstart.passive="step.stay()"
      @keydown="(e: KeyboardEvent) => e.key !== 'Escape' && e.key !== 'Tab' && step.stay()"
    >
      <FactoryStep
        v-if="text.tool === 'factory'"
        :view="view"
        :sentence="text.lines.join('\n')"
      />
      <template v-else>
        <li
          v-for="(l, i) in text.lines"
          :key="i"
          v-text="l"
        />
      </template>
    </component>
  </section>
</template>

<style scoped>
.sa{height:var(--step-area,max(220px,11.5rem));flex:none;display:flex;flex-direction:column;min-width:0;border:1px solid var(--line-2);border-radius:var(--r-md);background:var(--bg);overflow:hidden}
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
.sa-b{flex:1;min-height:0;display:flex;flex-direction:column}
.code{display:block;list-style:none;counter-reset:line;margin:0;padding:.5rem 0;flex:1;min-height:0;overflow:auto;font-size:var(--t-sm);line-height:1.5;color:var(--text-2)}
.code li{counter-increment:line;display:block;width:max-content;min-width:100%;min-height:1.5em;padding-right:.8rem;white-space:pre}
.code li::before{content:counter(line);display:inline-block;width:2rem;margin-right:.8rem;text-align:right;color:var(--text-3)}
</style>
