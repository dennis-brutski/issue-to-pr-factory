<!-- prototype: render (the frame, the phone's top line and .is-off) -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { connect } from './api';
import AppIcon from './components/base/AppIcon.vue';
import BasePill from './components/base/BasePill.vue';
import AppBanner from './components/shell/AppBanner.vue';
import PhoneTabs from './components/shell/PhoneTabs.vue';
import RunRail from './components/shell/RunRail.vue';
import StatusBar from './components/shell/StatusBar.vue';
import { useLayout } from './composables/useLayout';
import { useTheme } from './composables/useTheme';
import { hasSettings } from './router';
import { useCockpitStore } from './stores/cockpit';
import LiveDesk from './views/LiveDesk.vue';
import LivePending from './views/LivePending.vue';
import LoggedOut from './views/LoggedOut.vue';

const store = useCockpitStore();
const layout = useLayout();
const route = useRoute();
const router = useRouter();
useTheme();

const offline = computed(() => store.connection === 'offline');
const settings = computed(() => hasSettings(router));
// Until Live has its phone and wide layouts, a phone keeps the stand-in, and wide the rail keeps Running
// so every running run stays reachable from the desk view.
const isDesk = computed(() => route.matched.at(-1)?.components?.default === LiveDesk);
const railWide = computed(() => layout.value === 'wide' && route.name === 'live' && !isDesk.value);

let close: (() => void) | undefined;
onMounted(() => {
  close = connect({ state: (s) => store.receive(s), lost: () => store.lost(), loggedOut: () => store.loggedOut() });
});
onUnmounted(() => close?.());
</script>

<template>
  <LoggedOut v-if="store.connection === 'loggedOut'" />
  <div
    v-else-if="layout === 'phone'"
    class="app phone"
    :class="{ 'is-off': offline }"
  >
    <div class="top">
      <AppIcon
        name="factory"
        class="fac"
      />
      <span class="mono repo">{{ store.state?.repo }}</span>
      <span class="grow" />
      <BasePill
        v-if="store.halted"
        tone="fail"
      >
        <AppIcon name="x" />halted
      </BasePill>
      <BasePill
        v-else-if="offline"
        tone="idle"
      >
        <AppIcon name="offline" />offline
      </BasePill>
      <RouterLink
        v-if="settings"
        to="/settings"
        class="faint home"
      >
        <AppIcon name="lock" />home
      </RouterLink>
    </div>
    <AppBanner />
    <div class="scroll">
      <RouterView v-slot="{ Component }">
        <LivePending v-if="Component && isDesk" />
        <component
          :is="Component"
          v-else
        />
      </RouterView>
    </div>
    <PhoneTabs />
  </div>
  <div
    v-else
    class="app"
    :class="{ 'is-off': offline }"
  >
    <StatusBar />
    <AppBanner />
    <div class="body">
      <RunRail :wide="railWide" />
      <main
        id="main"
        class="main"
      >
        <RouterView />
      </main>
    </div>
  </div>
</template>

<style scoped>
.app{display:flex;flex-direction:column;height:100vh;height:100dvh;overflow:hidden}
.body{flex:1;display:flex;min-height:0}
.main{flex:1;min-width:0;overflow:auto;padding:1.25rem 1.5rem 2rem;display:flex;flex-direction:column;gap:1rem}
.is-off .body,.is-off .scroll{opacity:.5;filter:saturate(.25)}
.is-off *{animation-play-state:paused!important}
.top{display:flex;align-items:center;gap:.6rem;padding:.75rem 1rem .5rem;flex:none}
.fac{color:var(--run);font-size:1.2rem}
.repo{font-weight:600}
.grow{flex:1}
.home{display:inline-flex;gap:.3rem;align-items:center;font-size:var(--t-xs);text-decoration:none;min-height:2.75rem}
.scroll{flex:1;overflow:auto;padding:0 1rem 1rem;display:flex;flex-direction:column;gap:1rem}
</style>
