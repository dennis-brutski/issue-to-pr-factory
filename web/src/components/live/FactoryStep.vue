<!-- prototype: factoryStepH -->
<script setup lang="ts">
import AppIcon from '../base/AppIcon.vue';
import type { StepView } from '../../model/factoryStep';

// `view`: what the step runs, null for a step with nothing to list, which shows `sentence`.
defineProps<{ view: StepView | null; sentence: string }>();
</script>

<template>
  <div class="fs">
    <p
      v-if="!view"
      class="fs-p"
      data-sentence
    >
      {{ sentence }}
    </p>
    <template v-else-if="view.live">
      <div
        v-if="view.live.done"
        class="fs-r"
        data-done
      >
        <span
          class="fs-i ok"
          role="img"
          aria-label="finished"
        ><AppIcon name="check" /></span>
        <span
          class="mono fs-n"
          :title="view.live.done.names"
        >{{ view.live.done.names }}</span>
        <span class="mono fs-t">{{ view.live.done.time }}</span>
      </div>
      <div
        v-if="view.live.running"
        class="fs-r now-r"
        data-running
      >
        <span
          class="fs-i"
          role="img"
          aria-label="running"
        ><span class="fs-dot" /></span>
        <span
          class="mono fs-n"
          :title="view.live.running.name"
        >{{ view.live.running.name }}</span>
        <span class="mono fs-t">{{ view.live.running.time }}</span>
      </div>
      <div class="fs-o">
        <p
          v-if="view.note"
          class="fs-p"
          data-note
        >
          {{ view.note }}
        </p>
        <ul
          v-else
          class="mono fs-l"
          aria-label="Newest output"
          data-output
        >
          <li
            v-for="(l, i) in view.live.output"
            :key="i"
            v-text="l"
          />
        </ul>
      </div>
      <div
        v-if="view.live.next"
        class="fs-r fs-next"
        data-next
      >
        <span
          class="fs-i"
          role="img"
          aria-label="next"
        ><span class="fs-ring" /></span>
        <span
          class="mono fs-n"
          :title="view.live.next.name + view.live.next.more"
        >{{ view.live.next.name }}</span><span
          v-if="view.live.next.more"
          class="mono fs-more"
        >{{ view.live.next.more }}</span>
      </div>
    </template>
    <template v-else>
      <p
        v-if="view.note"
        class="fs-p"
        data-note
      >
        {{ view.note }}
      </p>
      <ul class="fs-all">
        <li
          v-for="(i, n) in view.list"
          :key="n"
          :class="['fs-r', i.tone]"
          data-item
        >
          <span
            class="fs-i"
            aria-hidden="true"
          ><AppIcon
            v-if="i.tone !== 'none'"
            :name="i.tone === 'fail' ? 'x' : 'check'"
          /><span
            v-else
            class="fs-ring"
          /></span>
          <span class="mono fs-n wrap">{{ i.name }}</span>
          <span
            v-if="i.word"
            class="fs-w"
          >{{ i.word }}</span>
          <span class="mono fs-t">{{ i.time }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.fs{flex:1;min-height:0;overflow:hidden auto;padding:.4rem .75rem;display:flex;flex-direction:column;gap:.15rem;font-size:var(--t-sm);line-height:1.5;color:var(--text-2)}
.fs-p{margin:0;overflow-wrap:anywhere}
.fs-r{display:flex;align-items:flex-start;gap:.6rem;min-width:0;flex:none;color:var(--text-3)}
.fs-i{width:1rem;height:1.5em;flex:none;display:grid;place-items:center}
.fs-i.ok,.done .fs-i{color:var(--done)}.fail .fs-i,.fail .fs-w{color:var(--fail)}
.fs-dot{width:.55rem;height:.55rem;border-radius:50%;background:var(--run)}
.fs-ring{width:.55rem;height:.55rem;border-radius:50%;border:1.5px solid var(--text-3)}
.fs-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fs-n.wrap{white-space:normal;overflow-wrap:anywhere;color:var(--text-2)}
/* The count of what comes later stays whole; the name before it is cut. */
.fs-next .fs-n{flex:0 1 auto}.fs-more{flex:none;margin-left:-.6rem;white-space:pre}
.now-r .fs-n{color:var(--text);font-weight:500}
.fs-t{flex:none;font-size:var(--t-xs);line-height:calc(1.5*var(--t-sm))}
.fs-w{flex:none}.fail .fs-w{font-weight:600}
/* As many whole lines as fit, the newest at the bottom; a taller list loses its oldest lines, never half of one. */
.fs-o{flex:1;min-height:0;container-type:size;overflow:hidden;margin-left:.45rem;padding-left:1.1rem;border-left:1px solid var(--line-2)}
.fs-l{list-style:none;margin:0;padding:0;max-height:100%;max-height:round(down,100cqh,1.5em);overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;font-size:var(--t-xs);line-height:1.5}
.fs-l li{flex:none;height:1.5em;overflow:hidden;text-overflow:ellipsis;white-space:pre}
.fs-all{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.3rem}
</style>
