<!-- prototype: I, ic -->
<script setup lang="ts">
import { computed } from 'vue';
import { type IconName, type IconPart, icons } from './icons';

const props = defineProps<{ name: IconName }>();
const parts = computed<IconPart[]>(() => icons[props.name]);
</script>

<template>
  <svg
    class="ico"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <template
      v-for="(part, i) in parts"
      :key="i"
    >
      <path
        v-if="part.el === 'path'"
        :d="part.d"
      />
      <rect
        v-else-if="part.el === 'rect'"
        :x="part.x"
        :y="part.y"
        :width="part.width"
        :height="part.height"
        :rx="part.rx"
      />
      <circle
        v-else
        :cx="part.cx"
        :cy="part.cy"
        :r="part.r"
      />
    </template>
  </svg>
</template>

<style scoped>
.ico{width:1em;height:1em;flex:none;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vertical-align:-.125em}
</style>
