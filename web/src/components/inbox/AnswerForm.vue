<!-- prototype: the .answer part of inboxCardH -->
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import BaseButton from '../base/BaseButton.vue';
import { useToasts } from '../../composables/useToasts';

const props = defineProps<{ issue: number; busy: boolean }>();
const emit = defineEmits<{ post: [answer: string]; cancel: [] }>();

const { toast } = useToasts();
const text = ref('');
const invalid = ref(false);
const field = ref<HTMLTextAreaElement | null>(null);
const hint = `Posted as a comment on #${props.issue}, then the run is retried.`;

onMounted(() => field.value?.focus());

function post() {
  if (!text.value.trim()) {
    invalid.value = true;
    field.value?.focus();
    toast({ text: 'Write an answer first.', icon: 'warn', tone: 'wait' });
    return;
  }
  emit('post', text.value);
}
</script>

<template>
  <div class="answer">
    <label :for="`ans-${issue}`">Your answer</label>
    <textarea
      :id="`ans-${issue}`"
      ref="field"
      v-model="text"
      :placeholder="hint"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="invalid = false"
    />
    <div class="row">
      <span class="faint note">{{ hint }}</span>
      <span class="grow" />
      <BaseButton
        variant="ghost"
        data-cancel
        title="Close the form without posting"
        @click="emit('cancel')"
      >
        Cancel
      </BaseButton>
      <BaseButton
        variant="primary"
        data-post
        title="Post the answer as a comment on the issue, then run the stage again"
        :disabled="busy"
        @click="post"
      >
        Post and retry
      </BaseButton>
    </div>
  </div>
</template>

<style scoped>
.answer{display:flex;flex-direction:column;gap:.5rem;padding:.9rem 1.15rem;border-top:1px solid var(--line);background:var(--surface-2);border-radius:0 0 var(--r-lg) var(--r-lg)}
.answer label{font-size:var(--t-sm);font-weight:600}
textarea{font:inherit;font-size:var(--t-sm);border-radius:var(--r-md);border:1px solid var(--line-2);background:var(--surface);color:var(--text);min-height:5.5rem;resize:vertical;padding:.6rem .75rem;line-height:1.5}
textarea[aria-invalid=true]{border-color:var(--fail)}
:global(.phone) textarea{min-height:7rem;font-size:var(--t-md)}
.row{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap}
.note{font-size:var(--t-xs)}
.grow{flex:1}
</style>
