<script setup lang="ts">
import { computed } from 'vue';
import { render } from '../../model/markdown';

const props = withDefaults(defineProps<{ text: string; inline?: boolean }>(), { inline: false });

// Safe for v-html: raw HTML is escaped and unsafe links are dropped (see model/markdown).
const html = computed(() => render(props.text, props.inline));
</script>

<template>
  <!-- eslint-disable vue/no-v-html -->
  <span
    v-if="inline"
    class="md md-inline"
    v-html="html"
  />
  <div
    v-else
    class="md"
    v-html="html"
  />
  <!-- eslint-enable vue/no-v-html -->
</template>

<style scoped>
.md{overflow-wrap:anywhere}
.md :deep(> :first-child){margin-top:0}
.md :deep(> :last-child){margin-bottom:0}
.md :deep(p),.md :deep(ul),.md :deep(ol),.md :deep(pre),.md :deep(blockquote){margin:.45rem 0}
.md :deep(ul),.md :deep(ol){padding-left:1.25rem}
.md :deep(li + li){margin-top:.15rem}
.md :deep(code){font-family:var(--f-mono);font-size:.92em;padding:.05rem .3rem;border-radius:var(--r-sm);background:var(--surface-2);border:1px solid var(--line)}
.md :deep(pre){padding:.5rem .65rem;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line);overflow-x:auto;line-height:1.5}
.md :deep(pre code){padding:0;border:0;background:none;font-size:var(--t-xs);white-space:pre}
.md :deep(blockquote){padding-left:.7rem;border-left:3px solid var(--line-2);color:var(--text-2)}
.md :deep(a){color:inherit;text-decoration:underline;text-underline-offset:2px}
.md :deep(h1),.md :deep(h2),.md :deep(h3),.md :deep(h4){font-size:1em;font-weight:600;margin:.6rem 0 .3rem}
</style>
