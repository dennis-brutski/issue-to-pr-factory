<!-- prototype: pipelineH, the legend in liveDeskH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import type { LiveStep } from '../../composables/useLiveStep';
import { useNow } from '../../composables/useNow';
import { useOpenRounds } from '../../composables/useOpenRounds';
import { duration } from '../../model/format';
import { type Round, roundSeconds, rounds, type ShownStep } from '../../model/rounds';
import type { Run } from '../../types';
import PipelineNode from './PipelineNode.vue';
import RoundFold from './RoundFold.vue';

// `step`: what decides the step on screen; with it, the steps of a running run are buttons that open them.
const props = withDefaults(defineProps<{ run: Run; compact?: boolean; step?: LiveStep }>(), { compact: false, step: undefined });

const now = useNow();
const open = useOpenRounds(() => props.run);

const all = computed(() => rounds(props.run, now.value));

/** One round as the pipeline draws it: folded, or its steps in rows of at most 8. */
const shown = computed(() => {
  const max = 8;
  const n = all.value.length;
  return all.value.map((round: Round, i) => {
    const last = i === n - 1;
    const old = n > 2 && !last;
    const rows = [];
    for (let k = 0; k < round.steps.length; k += max) rows.push(round.steps.slice(k, k + max));
    return {
      i, round, last, old, rows,
      folded: old && !open.has(i),
      // Only a running run's last round is happening now; an ended run's last round is summed up like the others.
      sum: last && props.run.status === 'running' ? 'now' : `${duration(roundSeconds(round))} · ${round.steps.length} steps`,
    };
  });
});

/** Opens a step; its round stays unfolded when a new one starts. */
function show(s: ShownStep, round: number) {
  open.keep(round);
  props.step?.open(s);
}
</script>

<template>
  <div
    :class="['rounds', compact && 'compact']"
    @keydown.esc="step?.follow()"
  >
    <template
      v-for="r in shown"
      :key="r.i"
    >
      <div
        v-if="r.folded"
        class="round"
      >
        <div class="rnd-l">
          <span class="lbl">Round {{ r.i + 1 }}</span><span class="mono">{{ r.sum }}</span>
        </div>
        <RoundFold
          :round="r.round"
          :compact="compact"
          :title="`Show the steps of round ${r.i + 1}`"
          @open="open.toggle(r.i)"
        />
      </div>
      <template v-else>
        <div
          v-for="(row, ri) in r.rows"
          :key="ri"
          :class="['round', !r.last && 'round-old']"
        >
          <div
            v-if="ri === 0 && r.round.loop"
            class="loop"
          >
            <AppIcon name="loop" />{{ r.round.loop }}
          </div>
          <div
            v-if="ri === 0"
            class="rnd-l"
          >
            <span class="lbl">Round {{ r.i + 1 }}</span><span class="mono">{{ r.sum }}</span>
          </div>
          <div
            v-else
            class="rnd-l"
          />
          <div class="trk">
            <PipelineNode
              v-for="(s, si) in row"
              :key="si"
              :class="ri > 0 && si === 0 && 'lead'"
              :step="s"
              :compact="compact"
              :pickable="!!step?.current"
              :on="step?.isOpen(s)"
              @open="show(s, r.i)"
            />
          </div>
        </div>
        <div
          v-if="r.old"
          class="round"
        >
          <span />
          <BaseButton
            variant="ghost"
            size="sm"
            class="refold"
            aria-expanded="true"
            :title="`Fold round ${r.i + 1} back into one line`"
            @click="open.toggle(r.i)"
          >
            fold round {{ r.i + 1 }}
          </BaseButton>
        </div>
      </template>
    </template>
    <div
      v-if="!compact"
      class="legend"
    >
      <span><span class="lg agent" />agent session</span>
      <span><span class="lg factory" />factory step</span>
      <span><span class="lg next" />still to come</span>
    </div>
  </div>
</template>

<style scoped>
.rounds{flex:1;min-width:0;padding:1.1rem 1.25rem;display:flex;flex-direction:column;gap:.5rem;overflow-x:auto}
.round{display:grid;grid-template-columns:5.25rem minmax(0,1fr);align-items:start;column-gap:.5rem}
.round-old{opacity:.7}
.rnd-l{padding-top:.45rem;display:flex;flex-direction:column;gap:.1rem;grid-column:1}
.rnd-l .mono{font-size:var(--t-xs);color:var(--text-3)}
.loop{grid-column:2;display:flex;align-items:center;gap:.4rem;font-size:var(--t-xs);color:var(--text-3);margin:0 0 .35rem 1.25rem}
.loop .ico{color:var(--fail)}
.trk{display:flex;align-items:flex-start;grid-column:2}
.refold{grid-column:2;justify-self:start}
.legend{display:flex;gap:1.25rem;margin:.35rem 0 0 5.75rem;font-size:var(--t-xs);color:var(--text-3);flex-wrap:wrap}
.legend>span{display:inline-flex;align-items:center;gap:.4rem}
.lg{width:.8rem;height:.8rem;border:2px solid var(--text-3)}
.lg.agent{border-radius:50%}.lg.factory{border-radius:.2rem}.lg.next{border-radius:.2rem;border-style:dashed}
.compact.rounds{padding:1rem 1.1rem}
.compact .round{grid-template-columns:minmax(0,1fr)}
.compact .rnd-l{flex-direction:row;gap:.6rem;padding:0;grid-column:1}
.compact .trk,.compact .loop,.compact .refold{grid-column:1}
.compact .loop{margin:0}
</style>
