<!-- prototype: emptyLiveH -->
<script setup lang="ts">
import { computed } from 'vue';
import { useCockpitStore } from '../../stores/cockpit';
import { useInboxStore } from '../../stores/inbox';
import AppIcon from '../base/AppIcon.vue';
import BaseCard from '../base/BaseCard.vue';

const inbox = useInboxStore();
const cockpit = useCockpitStore();
// Issues in the queue: nothing runs yet, but there is something to do.
const queued = computed(() => inbox.queued.length);
// A usage-limit wait in the poll line ("usage limit until 14:30"): the factory starts nothing until then.
const usageWait = computed(() => (cockpit.state?.poll ?? '').match(/usage limit until [^·]*[^·\s]/)?.[0] ?? null);
/** What the queue waits for, in words: only an issue that waits for no other one starts on the next poll. */
const waits = computed(() => {
  const n = queued.value;
  const issues = `${n} issue${n > 1 ? 's' : ''} wait${n > 1 ? '' : 's'}`;
  if (cockpit.halted) return `${issues}; the factory stops and starts none.`;
  if (usageWait.value) return `${issues} for the ${usageWait.value}.`;
  const free = inbox.queued.filter((q) => !q.waitsFor.length).length;
  if (!free) return `${issues} for other issues.`;
  return `${free} issue${free > 1 ? 's' : ''} wait${free > 1 ? '' : 's'} for the next poll.`;
});
</script>

<template>
  <BaseCard class="empty">
    <template v-if="queued">
      <div class="em-i">
        <AppIcon name="time" />
      </div>
      <b>Nothing running.</b>
      <span class="dim">{{ waits }}</span>
    </template>
    <template v-else>
      <div class="em-i">
        <AppIcon name="tag" />
      </div>
      <b>Nothing to do.</b>
      <span class="dim">Label an issue <span class="mono hint">agent:implement</span> to start.</span>
    </template>
    <slot />
  </BaseCard>
</template>

<style scoped>
.empty{padding:2.5rem 1.5rem;display:flex;flex-direction:column;align-items:center;gap:.6rem;text-align:center}
.em-i{width:3rem;height:3rem;border-radius:50%;display:grid;place-items:center;border:1px dashed var(--line-2);color:var(--text-3);font-size:1.3rem}
.hint{color:var(--text)}
</style>
