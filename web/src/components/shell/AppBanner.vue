<!-- prototype: bannersH -->
<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import { timeOfDay } from '../../model/format';
import { useCockpitStore } from '../../stores/cockpit';

const store = useCockpitStore();
// The local time the state froze.
const frozen = computed(() => timeOfDay(store.frozenAt ?? 0));
</script>

<template>
  <div
    v-if="store.connection === 'offline'"
    class="banner b-off"
    role="status"
  >
    <AppIcon
      name="offline"
      class="big"
    />
    <span><b>Factory offline — reconnecting…</b> <span class="dim">Numbers below are from {{ frozen }} and are not live.</span></span>
    <span class="grow" />
    <span class="mono dim">retrying</span>
  </div>
</template>

<style scoped>
.banner{display:flex;align-items:center;gap:.75rem;padding:.55rem 1rem;font-size:var(--t-sm);font-weight:500;flex:none}
.b-off{background:var(--surface-3);color:var(--text);border-bottom:1px solid var(--line-2)}
.big{font-size:1.1rem}
.grow{flex:1}
</style>
