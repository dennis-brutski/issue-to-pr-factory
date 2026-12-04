<!-- prototype: historyRunSkelH (a run of History while it loads) -->
<script setup lang="ts">
import BaseCard from '../base/BaseCard.vue';

const SUMMARY: [string, number][] = [['machine time', 55], ['waited for you', 40], ['cost', 60], ['sessions', 25], ['denied', 25]];
// Each timeline row: an agent (round) or factory (square) mark, and the width of its name.
const STEPS: [boolean, number][] = [[true, 30], [false, 45], [true, 60], [false, 35], [false, 50], [false, 40], [false, 55]];
// Each lane's blocks: where they start and how wide they are, in percent.
const LANES: [string, [number, number][]][] = [['agent', [[0, 18], [30, 36]]], ['factory', [[18, 12], [66, 30]]]];
</script>

<template>
  <div class="crumb">
    <RouterLink to="/history">
      History
    </RouterLink><span>/</span><span
      class="sk q"
      style="width:5rem"
    />
  </div>
  <div class="head">
    <span
      class="sk"
      style="width:3.4rem;height:1.6rem"
    /><span
      class="sk sk-v"
      style="width:min(26rem,60%)"
    />
  </div>
  <div
    class="sum"
    aria-busy="true"
  >
    <span
      class="sr"
      role="status"
    >Loading…</span>
    <BaseCard
      v-for="[label, w] in SUMMARY"
      :key="label"
      as="div"
    >
      <div class="lbl">
        {{ label }}
      </div>
      <span
        class="sk sk-v"
        :style="{ width: `${w}%`, marginTop: '.35rem' }"
      />
    </BaseCard>
  </div>
  <div
    class="split"
    aria-hidden="true"
  >
    <BaseCard>
      <div class="card-h">
        <h2 class="h2">
          Timeline
        </h2>
      </div>
      <ol class="tl">
        <li
          v-for="([agent, w], i) in STEPS"
          :key="i"
          class="tr"
        >
          <span
            class="sk q"
            style="width:2.4rem;margin-top:.5rem"
          />
          <span :class="['sk-mark', agent ? 'a' : 'f']" />
          <div>
            <span
              class="sk sk-t"
              :style="{ width: `${w}%`, marginTop: '.45rem' }"
            />
          </div>
          <span
            class="sk q"
            style="width:2rem;margin-top:.5rem"
          />
        </li>
      </ol>
    </BaseCard>
    <div class="side">
      <BaseCard>
        <div class="card-h plain">
          <h2 class="h2">
            Who spent the time
          </h2>
        </div>
        <div class="lanes">
          <div
            v-for="[name, blocks] in LANES"
            :key="name"
            class="lane"
          >
            <span class="lane-l">{{ name }}</span>
            <span
              v-for="([x, w], i) in blocks"
              :key="i"
              class="sk blk"
              :style="{ left: `${x}%`, width: `${w}%` }"
            />
          </div>
        </div>
        <div class="gap" />
      </BaseCard>
      <BaseCard class="outc">
        <span class="lbl">Outcome</span>
        <span
          class="sk sk-v"
          style="width:60%"
        />
        <span
          class="sk q"
          style="width:80%"
        />
      </BaseCard>
    </div>
  </div>
</template>

<style scoped>
/* As HistoryRun's layout. */
.crumb{font-size:var(--t-sm);color:var(--text-3);display:flex;gap:.4rem;align-items:center}
.crumb a{color:var(--text-2);text-decoration:none}
.head{display:flex;align-items:center;gap:.7rem}
.sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:1rem}
.sum .card{padding:.8rem 1rem}
.split{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:1rem;align-items:start}
.side{display:flex;flex-direction:column;gap:1rem}
.card-h{display:flex;align-items:center;gap:.6rem;padding:.7rem 1rem;border-bottom:1px solid var(--line);flex-wrap:wrap}
.card-h.plain{border:0}
.h2{margin:0;font-size:var(--t-sm);font-weight:600}
.tl{list-style:none;margin:0;padding:.6rem 0}
.tr{display:grid;grid-template-columns:3.5rem 1.75rem minmax(0,1fr) auto;gap:.75rem;align-items:start;padding:.4rem 1.1rem;position:relative}
.tr::after{content:"";position:absolute;left:calc(1.1rem + 3.5rem + .75rem + .875rem - 1px);top:2.1rem;bottom:-.4rem;width:2px;background:var(--line-2)}
.tr:last-child::after{display:none}
.lanes{position:relative;padding:0 1.1rem 0 5rem}
.lane{position:relative;height:2.75rem;border-top:1px solid var(--line)}.lane:last-of-type{border-bottom:1px solid var(--line)}
.lane-l{position:absolute;left:-4rem;top:0;bottom:0;display:flex;align-items:center;font-size:var(--t-xs);font-weight:600;color:var(--text-2)}
.blk{position:absolute;top:.75rem;height:1.25rem}
.gap{height:.9rem}
.outc{padding:1rem 1.1rem;display:flex;flex-direction:column;gap:.6rem}
@media (max-width:1100px){.split{grid-template-columns:1fr}}
</style>
