<script setup lang="ts">
import { computed, watch } from 'vue';
import { call, pathOf } from '../../api';
import type { OpenedStep } from '../../composables/useLiveStep';
import { factoryText, inLogs, needsLogs, sessionOf, stillToCome } from '../../model/opened';
import { useReadsStore } from '../../stores/reads';
import type { RunSteps } from '../../types';
import DecisionList from '../base/DecisionList.vue';
import UsageLine from '../base/UsageLine.vue';
import FactoryStep from './FactoryStep.vue';

// What a pipeline step the reader opened did, or will do.
const props = defineProps<{ opened: OpenedStep }>();

const reads = useReadsStore();
const params = computed(() => ({ target: props.opened.target, issue: props.opened.issue }));
const key = computed(() => pathOf('GET /api/runs/:target/:issue/steps', params.value));
const read = computed(() => reads.entries[key.value]);
const logs = computed(() => (read.value?.data ?? null) as RunSteps | null);
const step = computed(() => props.opened.step);
const needed = computed(() => needsLogs(step.value, props.opened.entry));
/** The logs are needed, and do not have the step (yet). */
const missing = computed(() => needed.value && !inLogs(logs.value, step.value));

// Read when a step is opened whose result is not there yet: not on every new state, and not again for one that is.
watch(() => props.opened, () => {
  if (missing.value) void reads.read(key.value, () => call('GET /api/runs/:target/:issue/steps', params.value));
}, { immediate: true });

const session = computed(() => (step.value.kind === 'agent' && logs.value ? sessionOf(logs.value, step.value) : null));
const factory = computed(() => factoryText(step.value, props.opened.entry, logs.value));
</script>

<template>
  <div class="op">
    <p
      v-if="step.status === 'next'"
      class="op-p"
      data-sentence
    >
      {{ stillToCome(step) }}
    </p>
    <p
      v-else-if="missing && read?.loading"
      class="op-p faint"
    >
      Loading…
    </p>
    <p
      v-else-if="missing && read?.error"
      class="op-p"
      role="alert"
    >
      Could not load what the step did: {{ read.error }}
    </p>
    <template v-else-if="step.kind === 'agent'">
      <span
        v-if="session?.note"
        class="faint"
        data-note
      >{{ session.note }}</span>
      <UsageLine
        v-if="session?.detail"
        :text="session.detail"
        data-usage
      />
      <DecisionList
        v-if="session?.decisions.length"
        class="op-d"
        :decisions="session.decisions"
        stacked
      />
      <p
        v-if="!session?.ended"
        class="op-p"
      >
        This session ended without a result.
      </p>
    </template>
    <template v-else>
      <FactoryStep
        class="op-f"
        :view="factory.view"
        :sentence="factory.sentence"
      />
      <UsageLine
        v-if="factory.detail"
        :text="factory.detail"
        data-usage
      />
    </template>
  </div>
</template>

<style scoped>
/* Its own height, up to the step area's largest: then it scrolls. */
.op{flex:1 1 auto;min-height:0;overflow:hidden auto;padding:.5rem .75rem .7rem;font-size:var(--t-sm);line-height:1.5;color:var(--text-2);overflow-wrap:anywhere}
.op-p{margin:0}
.op-d{margin-top:.5rem}
.op .op-f{padding:0;overflow:visible}
</style>
