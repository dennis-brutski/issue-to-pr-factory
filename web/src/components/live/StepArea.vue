<!-- prototype: stepAreaH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import StatusDot from '../base/StatusDot.vue';
import type { LiveStep } from '../../composables/useLiveStep';
import { useNow } from '../../composables/useNow';
import { stepText } from '../../model/activity';
import { stepLabel, stepView } from '../../model/factoryStep';
import { duration, kindTitle } from '../../model/format';
import { stepTime } from '../../model/rounds';
import BaseChip from '../base/BaseChip.vue';
import FactoryStep from './FactoryStep.vue';
import OpenedStep from './OpenedStep.vue';
import { TOOL_ICON, TOOL_NAME } from './tools';

// `step`: which step to show, and whether it follows the run. `phone`: the newer count goes into the meta line, so the title is not cut.
const props = withDefaults(defineProps<{ step: LiveStep; phone?: boolean }>(), { phone: false });

const now = useNow();
const text = computed(() => (props.step.shown ? stepText(props.step.shown) : null));
/** What a factory step with commands or test files runs; null for any other step. */
const view = computed(() => {
  const { shown, detail, took } = props.step;
  return shown && detail ? stepView(shown.text, detail, now.value, took === null) : null;
});

/** The pipeline step the reader opened: how it ended and its time under its name. */
const opened = computed(() => {
  const step = props.step.opened?.step;
  if (!step) return null;
  const state = { next: 'Still to come', failed: 'failed', done: 'finished', running: 'running' }[step.status];
  return { ...step, name: stepLabel(step.name), meta: [state, stepTime(step)].filter(Boolean).join(' · ') };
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
    v-if="opened || text"
    :class="['sa', step.following && 'following', opened && 'opened']"
    aria-label="Step"
    @keydown.esc="step.follow()"
  >
    <div
      v-if="opened"
      class="sa-h one"
    >
      <span
        :class="['sa-m', opened.kind, opened.status]"
        aria-hidden="true"
      ><AppIcon
        v-if="opened.status !== 'next'"
        :name="opened.status === 'failed' ? 'x' : 'check'"
      /></span>
      <div class="sa-t">
        <div class="sa-n">
          <span
            class="sa-title"
            data-title
          >{{ opened.name }}</span>
          <BaseChip
            :kind="opened.kind === 'factory' ? 'factory' : 'default'"
            :title="kindTitle(opened.kind)"
          >
            {{ opened.kind }}
          </BaseChip>
        </div>
        <div
          class="mono faint sa-meta"
          data-meta
        >
          {{ opened.meta }}
        </div>
      </div>
      <BaseButton
        class="sa-back"
        @click="step.follow()"
      >
        <AppIcon name="chevD" />Back to now
      </BaseButton>
    </div>
    <div
      v-else-if="text"
      class="sa-h"
    >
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
    <OpenedStep
      v-if="step.opened"
      :key="`${step.opened.step.name} ${step.opened.step.startedAt}`"
      :opened="step.opened"
      class="sa-b"
      tabindex="0"
      role="group"
      :aria-label="step.opened.step.status === 'next' ? 'What the step will do' : 'What the step did'"
    />
    <component
      :is="text.tool === 'factory' ? 'div' : 'ol'"
      v-else-if="text"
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
/* An opened pipeline step grows with its text, up to a limit; then the text scrolls. */
.sa.opened{height:auto;min-height:var(--step-area,max(220px,11.5rem));max-height:480px}
.sa-m{width:1.6rem;height:1.6rem;flex:none;display:grid;place-items:center;border:2px solid var(--done);color:var(--done);background:var(--done-bg);font-size:.8rem}
.sa-m.agent{border-radius:50%}.sa-m.factory{border-radius:.35rem}
.sa-m.failed{border-color:var(--fail);color:var(--fail);background:var(--fail-bg)}
.sa-m.next{border-color:var(--line-2);border-style:dashed;background:transparent}
.sa-n{display:flex;align-items:center;gap:.5rem;min-width:0}
.sa-h{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .65rem;padding:.5rem .75rem;border-bottom:1px solid var(--line);background:var(--surface);flex:none;min-width:0}
.sa-h.one{flex-wrap:nowrap}.one .sa-t{flex:1 1 0}
.sa-i{color:var(--text-3);flex:none}
.sa-t{flex:1 1 12rem;min-width:0}
.sa-title{font-size:var(--t-md);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-meta{font-size:var(--t-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-follow{display:inline-flex;align-items:center;gap:.4rem;font-size:var(--t-sm);color:var(--run);white-space:nowrap;flex:none}
.sa-newer{font-size:var(--t-sm);white-space:nowrap;flex:none}
.sa .sa-back{flex:none;background:transparent;border-color:color-mix(in srgb,var(--run) 35%,transparent);color:var(--run)}
.sa .sa-back:hover{background:var(--run-bg)}
.sa-b{flex:1;min-height:0;display:flex;flex-direction:column}
.opened .sa-b{flex:1 1 auto;display:block}
.code{display:block;list-style:none;counter-reset:line;margin:0;padding:.5rem 0;flex:1;min-height:0;overflow:auto;font-size:var(--t-sm);line-height:1.5;color:var(--text-2)}
.code li{counter-increment:line;display:block;width:max-content;min-width:100%;min-height:1.5em;padding-right:.8rem;white-space:pre}
.code li::before{content:counter(line);display:inline-block;width:2rem;margin-right:.8rem;text-align:right;color:var(--text-3)}
</style>
