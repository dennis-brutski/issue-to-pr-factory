<!-- prototype: emptyLiveH -->
<script setup lang="ts">
import { computed } from 'vue';
import { useInboxStore } from '../../stores/inbox';
import AppIcon from '../base/AppIcon.vue';
import BaseCard from '../base/BaseCard.vue';

const inbox = useInboxStore();
// Issues in the queue: nothing runs yet, but there is something to do.
const queued = computed(() => inbox.queued.length);
</script>

<template>
  <BaseCard class="empty">
    <template v-if="queued">
      <div class="em-i">
        <AppIcon name="time" />
      </div>
      <b>Nothing running.</b>
      <span class="dim">{{ queued }} issue{{ queued > 1 ? 's' : '' }} wait{{ queued > 1 ? '' : 's' }} for the next poll.</span>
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
