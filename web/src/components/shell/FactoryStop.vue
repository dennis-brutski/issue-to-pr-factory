<script setup lang="ts">
import { computed, ref } from 'vue';
import { stopFactory } from '../../api';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import { useCockpitStore } from '../../stores/cockpit';

const store = useCockpitStore();
// The step this page asked for; the factory's phase says the rest, so Ctrl-C in the terminal counts as the first step.
const sent = ref<'finish' | 'kill' | null>(null);
const busy = ref(false);
const error = ref('');

const stopping = computed(() => sent.value !== null || store.halted);
/** What to show: the stop button, the kill button while it stops, killing, or stopped once the factory is gone. */
const view = computed(() => {
  if (store.state?.phase === 'stopped' || store.connection === 'ended' || (stopping.value && store.connection === 'offline')) return 'stopped';
  if (sent.value === 'kill') return 'killing';
  return stopping.value ? 'stopping' : 'running';
});

async function send() {
  if (busy.value) return;
  busy.value = true;
  const r = await stopFactory();
  busy.value = false;
  error.value = r.ok ? '' : r.error;
  if (r.ok) sent.value = r.step;
}
</script>

<template>
  <span class="fs">
    <span
      v-if="view === 'stopped'"
      class="fs-t"
      title="The factory has exited: start it again in the terminal"
    >factory stopped</span>
    <span
      v-else-if="view === 'killing'"
      class="fs-t"
      title="The factory kills every agent and exits"
    >killing…</span>
    <template v-else-if="view === 'stopping'">
      <span
        class="fs-t"
        title="The factory starts no new runs and exits once the running agents finish"
      >stopping…</span>
      <BaseButton
        variant="danger"
        size="sm"
        data-kill-all
        title="Kill every agent now and exit: their commits resume on the next start"
        :disabled="busy"
        @click="send"
      ><AppIcon name="x" />Kill all now</BaseButton>
    </template>
    <BaseButton
      v-else
      variant="stop"
      size="sm"
      data-stop-factory
      title="Start no new runs, let the running agents finish, then exit"
      :disabled="busy"
      @click="send"
    ><AppIcon name="stop" />Stop factory</BaseButton>
    <span
      v-if="error"
      class="fs-err"
      role="alert"
    >{{ error }}</span>
  </span>
</template>

<style scoped>
.fs{display:inline-flex;align-items:center;gap:.5rem;white-space:nowrap}
.fs-t{font-weight:600}
.fs-err{color:var(--fail);font-size:var(--t-xs);white-space:normal}
</style>
