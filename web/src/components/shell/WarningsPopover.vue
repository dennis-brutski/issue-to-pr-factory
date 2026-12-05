<!-- prototype: the warnings dialog in statusBarH -->
<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import BaseCard from '../base/BaseCard.vue';

defineProps<{ warnings: string[] }>();
const open = defineModel<boolean>('open', { default: false });

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false;
}
onMounted(() => document.addEventListener('keydown', onKey));
onUnmounted(() => document.removeEventListener('keydown', onKey));
</script>

<template>
  <BaseCard
    v-if="open && warnings.length"
    as="div"
    class="warnings"
    role="dialog"
    aria-label="Warnings"
  >
    <div class="head">
      <b>Warnings</b>
      <span class="grow" />
      <BaseButton
        variant="ghost"
        size="sm"
        title="Close the warnings"
        @click="open = false"
      >
        Close
      </BaseButton>
    </div>
    <div
      v-for="(w, i) in warnings"
      :key="i"
      class="w"
    >
      <AppIcon name="warn" /><span>{{ w }}</span>
    </div>
  </BaseCard>
</template>

<style scoped>
.warnings{position:fixed;top:2.75rem;left:30%;z-index:30;padding:1rem;width:24rem;max-width:calc(100vw - 2rem);box-shadow:var(--pop);white-space:normal}
.head{display:flex;align-items:center;margin-bottom:.5rem}
.grow{flex:1}
.w{display:flex;gap:.5rem;font-size:var(--t-sm);color:var(--wait)}
</style>
