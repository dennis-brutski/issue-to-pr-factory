<!-- prototype: freshH (a page header's "updated … ago" and Reload, while kept data stays on screen) -->
<script setup lang="ts">
import { computed } from 'vue';
import { useNow } from '../../composables/useNow';
import AppIcon from './AppIcon.vue';

// `at`: when the data on screen was read (null: not known). `reading`: a new read is under way. `error`: why the last
// read failed (null: it did not).
const props = defineProps<{ at: number | null; reading: boolean; error: string | null }>();
const emit = defineEmits<{ reload: [] }>();
const now = useNow();

const age = computed(() => {
  if (props.at === null) return '';
  const m = Math.floor((now.value - props.at) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
});

function reload() {
  if (!props.reading) emit('reload');
}
</script>

<template>
  <span :class="['fresh', { busy: reading, fail: error }]">
    <span
      v-if="error"
      role="alert"
    >could not refresh: {{ error }}</span>
    <span v-else-if="age">updated {{ age }}</span>
    <span
      v-if="reading"
      class="sr"
      role="status"
    >Refreshing…</span>
    <button
      type="button"
      class="btn-re"
      aria-label="Reload"
      title="Reload"
      :aria-disabled="reading ? 'true' : undefined"
      @click="reload"
    ><AppIcon name="retry" /></button>
  </span>
</template>

<style scoped>
.fresh{display:inline-flex;align-items:center;gap:.25rem;font-size:var(--t-xs);color:var(--text-3)}
.fresh.fail{color:var(--fail)}
.btn-re{width:1.75rem;height:1.75rem;display:inline-grid;place-items:center;padding:0;border:0;border-radius:var(--r-md);background:transparent;color:var(--text-3);cursor:pointer;transition:background var(--d-fast),color var(--d-fast)}
.btn-re:hover{background:var(--surface-2);color:var(--text)}
:global(.phone .btn-re){width:2.75rem;height:2.75rem}
.busy .btn-re{cursor:default}
.busy .btn-re .ico{animation:turn var(--d-pulse) linear infinite}
@keyframes turn{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.busy .btn-re{opacity:.5}}
</style>
