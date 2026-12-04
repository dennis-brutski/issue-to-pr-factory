<!-- prototype: qrSvg -->
<script setup lang="ts">
import { computed } from 'vue';
import { encode } from 'uqr';

const props = defineProps<{ text: string }>();

// One path of 1×1 squares, one per dark module, with a one-module border.
const qr = computed(() => {
  const { size, data } = encode(props.text, { border: 1 });
  const d = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  return { size, d };
});
</script>

<template>
  <svg
    class="qr"
    :viewBox="`0 0 ${qr.size} ${qr.size}`"
    role="img"
    aria-label="QR code of the home-network link with the login token"
    shape-rendering="crispEdges"
  >
    <path :d="qr.d" />
  </svg>
</template>

<style scoped>
.qr{width:13.5rem;height:13.5rem;padding:.6rem;background:var(--qr-paper);border-radius:.4rem;fill:var(--qr-ink)}
</style>
