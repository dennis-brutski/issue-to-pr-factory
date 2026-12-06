<!-- prototype: settingsH (a row of Operating settings) -->
<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { appliesText, DESCRIPTIONS, fieldText, parseField, sourceText, sourceTitle } from '../../model/settings';
import { useSettingsStore } from '../../stores/settings';
import type { Settings } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import BaseChip from '../base/BaseChip.vue';

const SAVE_AFTER_MS = 350;

const props = defineProps<{ setting: Settings['settings'][number] }>();
const store = useSettingsStore();

const text = ref(fieldText(props.setting.value));
// The text last saved or read from the server: a field left as it is saves nothing.
let saved = text.value;
const error = ref<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

// A new value from the server shows in the field, unless the owner has typed more since the last save.
watch(() => props.setting.value, (value) => {
  const shown = fieldText(value);
  if (text.value === saved) text.value = shown;
  saved = shown;
});

const fileSays = computed(() => {
  const { value, fileValue } = props.setting;
  return JSON.stringify(value) === JSON.stringify(fileValue) ? null : fieldText(fileValue) || 'not set';
});

async function save() {
  clearTimeout(timer);
  if (text.value === saved) return;
  saved = text.value;
  error.value = await store.change(props.setting.key, parseField(props.setting.key, text.value));
}
function typed() {
  clearTimeout(timer);
  timer = setTimeout(save, SAVE_AFTER_MS);
}
async function reset() {
  clearTimeout(timer);
  error.value = await store.reset(props.setting.key);
  if (!error.value) text.value = saved = fieldText(props.setting.value);
}
onUnmounted(() => clearTimeout(timer));

const id = computed(() => `set-${props.setting.key}`);
const errorId = computed(() => `err-${props.setting.key}`);
</script>

<template>
  <div class="srow">
    <div>
      <label
        class="sn"
        :for="id"
      >{{ setting.key }}</label>
      <div class="sd">
        {{ DESCRIPTIONS[setting.key] ?? '' }}
      </div>
    </div>
    <input
      :id="id"
      v-model="text"
      class="inp"
      :style="{ '--chars': text.length }"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="error ? errorId : undefined"
      @input="typed"
      @blur="save"
    >
    <div class="smeta">
      <BaseChip
        :class="{ 'src-page': setting.source === 'page', 'src-local': setting.source === 'local' }"
        :title="sourceTitle(setting.source)"
      >
        {{ sourceText(setting.source) }}
      </BaseChip>
      <button
        v-if="setting.source === 'page'"
        class="linkbtn"
        type="button"
        title="Drop this page's value and use the file's again"
        @click="reset"
      >
        reset
      </button>
      <span>·</span>
      <span
        data-applies
        title="When a change takes effect"
      >{{ appliesText(setting.applies) }}</span>
      <span
        v-if="fileSays !== null"
        data-file
        title="The value in the file, which this page's value covers"
      >· file says {{ fileSays }}</span>
    </div>
    <div
      v-if="error"
      :id="errorId"
      class="err-t"
    >
      <AppIcon name="x" />{{ error }}
    </div>
  </div>
</template>

<style scoped>
.srow{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(14rem,auto) minmax(0,1fr);gap:1.25rem;align-items:center;padding:.85rem 1.25rem;border-bottom:1px solid var(--line)}
.srow:last-child{border-bottom:0}
.sn{font-family:var(--f-mono);font-weight:600}
.sd{font-size:var(--t-sm);color:var(--text-2);margin-top:.1rem}
.inp{font:inherit;font-size:var(--t-sm);border-radius:var(--r-md);border:1px solid var(--line-2);color:var(--text);height:2.25rem;padding:0 .65rem;width:100%;font-family:var(--f-mono);background:var(--surface-2)}
.inp[aria-invalid=true]{border-color:var(--fail);background:var(--fail-bg)}
.smeta{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;font-size:var(--t-xs);color:var(--text-3)}
.linkbtn{background:none;border:0;padding:0;color:var(--run);font-weight:600;cursor:pointer;font-size:var(--t-xs);text-decoration:underline}
.chip.src-page{color:var(--run);border-color:color-mix(in srgb,var(--run) 45%,transparent);background:var(--run-bg)}
.chip.src-local{color:var(--text);border-color:var(--text-3)}
.err-t{grid-column:2/4;color:var(--fail);font-size:var(--t-sm);display:flex;gap:.4rem;align-items:center;margin-top:-.4rem}
/* The column grows to a long value: one mono character is 1ch, plus the padding and border. */
@media (min-width:1101px){.inp{min-width:min(calc(var(--chars) * 1ch + 1.3rem + 2px),36rem)}}
@media (max-width:1100px){.srow{grid-template-columns:1fr}.err-t{grid-column:1}}
</style>
