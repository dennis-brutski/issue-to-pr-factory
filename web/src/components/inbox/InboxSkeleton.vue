<!-- prototype: inboxSkelH (inbox cards while the inbox loads) -->
<script setup lang="ts">
import { computed } from 'vue';
import BaseCard from '../base/BaseCard.vue';

// `cards`: how many to draw. `one`: a single column, as on a phone.
const props = withDefaults(defineProps<{ cards?: number; one?: boolean }>(), { cards: 3, one: false });

// Each card: the title's width, then its text lines' widths, in percent.
const CARDS: [number, number[]][] = [[45, [100, 85, 35]], [35, [90, 55]], [55, [100, 70, 30]]];
const shown = computed(() => CARDS.slice(0, props.cards));
</script>

<template>
  <div
    :class="['icols', { one }]"
    aria-busy="true"
  >
    <span
      class="sr"
      role="status"
    >Loading…</span>
    <BaseCard
      v-for="([title, lines], i) in shown"
      :key="i"
      as="article"
      class="ic"
      aria-hidden="true"
    >
      <div class="ic-b">
        <div class="ic-h">
          <span class="sk sk-tag" /><span
            class="sk sk-t"
            :style="{ width: `${title}%` }"
          /><span class="grow" /><span class="sk sk-chip" />
        </div>
        <span
          class="sk"
          style="height:1.1rem;width:40%"
        />
        <span
          v-for="(w, j) in lines"
          :key="j"
          class="sk q"
          :style="{ width: `${w}%` }"
        />
      </div>
      <div class="ic-a">
        <span
          class="sk sk-btn"
          style="width:9rem"
        /><span
          class="sk sk-btn q"
          style="width:5rem"
        />
      </div>
    </BaseCard>
  </div>
</template>

<style scoped>
/* As InboxPage's columns and InboxCard. */
.icols{display:grid;grid-template-columns:repeat(auto-fill,minmax(26rem,1fr));gap:1rem;align-items:start}
.icols.one{grid-template-columns:1fr}
.ic{display:flex;flex-direction:column}
.ic-b{padding:1rem 1.15rem;display:flex;flex-direction:column;gap:.6rem}
.ic-h{display:flex;align-items:center;gap:.55rem;flex-wrap:wrap}
.grow{flex:1}
.ic-a{display:flex;gap:.5rem;flex-wrap:wrap;padding:.8rem 1.15rem;border-top:1px solid var(--line);align-items:center}
</style>
