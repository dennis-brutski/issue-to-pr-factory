<!-- prototype: render (Live: livePhoneH, liveDeskH or liveWideH by the layout) -->
<script setup lang="ts">
import { useLayout } from '../composables/useLayout';
import LiveDesk from './LiveDesk.vue';
import LivePhone from './LivePhone.vue';
import LiveWide from './LiveWide.vue';

const layout = useLayout();
</script>

<template>
  <LivePhone v-if="layout === 'phone'" />
  <LiveWide v-else-if="layout === 'wide'" />
  <LiveDesk v-else />
</template>
