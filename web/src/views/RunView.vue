<!-- prototype: render (a run: runPhoneH on a phone, else liveDeskH with that run) -->
<script setup lang="ts">
import { useLayout } from '../composables/useLayout';
import LiveDesk from './LiveDesk.vue';
import RunPhone from './RunPhone.vue';

const layout = useLayout();
</script>

<template>
  <RunPhone v-if="layout === 'phone'" />
  <LiveDesk v-else />
</template>
