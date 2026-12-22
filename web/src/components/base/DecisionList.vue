<script setup lang="ts">
import MarkdownText from './MarkdownText.vue';

// What a session decided (model/history decisionsOf). `stacked`: each key above its text, instead of beside it.
withDefaults(defineProps<{ decisions: { key: string; text: string }[]; stacked?: boolean }>(), { stacked: false });
</script>

<template>
  <dl :class="['pairs', stacked && 'stacked']">
    <template
      v-for="d in decisions"
      :key="d.key"
    >
      <dt>{{ d.key }}</dt>
      <dd>
        <MarkdownText :text="d.text" />
      </dd>
    </template>
  </dl>
</template>

<style scoped>
.pairs{margin:0;display:grid;grid-template-columns:max-content minmax(0,1fr);gap:.3rem .8rem}
.pairs dt{font-weight:600;color:var(--text)}
.pairs dd{margin:0}
.stacked{grid-template-columns:minmax(0,1fr);gap:.1rem}
.stacked dd+dt{margin-top:.55rem}
</style>
