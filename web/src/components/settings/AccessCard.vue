<!-- prototype: settingsH (the Access card) -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { access as readAccess } from '../../api';
import { useNow } from '../../composables/useNow';
import { useToasts } from '../../composables/useToasts';
import { clock } from '../../model/format';
import { fingerprintGroups } from '../../model/settings';
import type { Access } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import BaseButton from '../base/BaseButton.vue';
import BaseCard from '../base/BaseCard.vue';
import QrCode from './QrCode.vue';

const QR_MS = 60_000;

// The addresses stay in this component only: the home link holds the login token.
const addresses = ref<Access | null>(null);
const error = ref<string | null>(null);
const links = computed(() => [
  { label: 'this computer', url: addresses.value?.local ?? null },
  { label: 'home network', url: addresses.value?.home ?? null },
].filter((l): l is { label: string; url: string } => l.url !== null));
const groups = computed(() => fingerprintGroups(addresses.value?.fingerprint ?? ''));

const { toast } = useToasts();
const copied = ref<string | null>(null);
// "Copied" shows only once the write worked: a page without a clipboard, or a refused write, gets a toast instead.
async function copy(url: string) {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(url);
    copied.value = url;
  } catch {
    copied.value = null;
    toast({ text: 'Copying failed. Select the link and copy it by hand.', icon: 'warn', tone: 'fail' });
  }
}

// The QR code shows for 60 s at most, and hides as soon as the window loses focus or the page is hidden.
const now = useNow();
const qrUntil = ref<number | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
const left = computed(() => clock(Math.max(0, (qrUntil.value ?? 0) - now.value) / 1000));
function hideQr() {
  clearTimeout(timer);
  qrUntil.value = null;
}
function toggleQr() {
  if (qrUntil.value !== null) return hideQr();
  qrUntil.value = Date.now() + QR_MS;
  timer = setTimeout(hideQr, QR_MS);
}
function onVisibility() {
  if (document.visibilityState === 'hidden') hideQr();
}

onMounted(async () => {
  window.addEventListener('blur', hideQr);
  document.addEventListener('visibilitychange', onVisibility);
  const r = await readAccess();
  if (r.ok) addresses.value = r.answer;
  else error.value = r.error;
});
onUnmounted(() => {
  hideQr();
  window.removeEventListener('blur', hideQr);
  document.removeEventListener('visibilitychange', onVisibility);
});
</script>

<template>
  <BaseCard
    id="access"
    aria-label="Access"
  >
    <div class="sec-c-h">
      <h2>Access</h2><span class="dim sub">who can open this page, and how to open it on your phone</span>
    </div>
    <div
      v-if="error"
      class="note err"
    >
      <AppIcon name="x" /><span>{{ error }}</span>
    </div>
    <div
      v-else-if="addresses"
      class="acc"
    >
      <div>
        <div
          v-for="link in links"
          :key="link.label"
          class="link"
        >
          <span class="lbl">{{ link.label }}</span>
          <span class="lk">{{ link.url }}</span>
          <BaseButton
            title="Copy the link"
            @click="copy(link.url)"
          >
            <AppIcon name="copy" />{{ copied === link.url ? 'Copied' : 'Copy' }}
          </BaseButton>
        </div>
        <div
          v-if="groups.length"
          class="link cert"
        >
          <span class="lbl cert-l">certificate</span>
          <div class="cert-b">
            <div
              class="fp"
              aria-label="SHA-256 fingerprint"
            >
              <span class="faint">SHA-256</span>
              <span
                v-for="(g, i) in groups"
                :key="i"
              >{{ g }}</span>
            </div>
            <div class="dim small">
              Your phone warns once about this certificate. Check that it shows this fingerprint, then accept it.
            </div>
          </div>
          <span />
        </div>
        <div
          v-if="addresses.homeLink"
          class="note warn-note"
        >
          <AppIcon
            name="warn"
            class="warn-i"
          /><span>The QR code holds your login token. Whoever scans it is logged in — show it only to your own phone.</span>
        </div>
      </div>
      <div
        v-if="addresses.homeLink"
        class="qr-box"
      >
        <template v-if="qrUntil !== null">
          <span class="lbl">Open on phone</span>
          <QrCode :text="addresses.homeLink" />
          <div class="mono faint tiny">
            hides in <span class="left">{{ left }}</span> · or when this page loses focus
          </div>
          <BaseButton
            data-qr-toggle
            title="Hide the QR code now"
            @click="toggleQr"
          >
            <AppIcon name="eyeoff" />Hide QR code
          </BaseButton>
        </template>
        <template v-else>
          <AppIcon
            name="qr"
            class="qr-i"
          />
          <span class="dim small">Scan with your phone to open the page, already logged in.</span>
          <BaseButton
            variant="primary"
            class="show"
            data-qr-toggle
            title="Show a QR code that opens this page on your phone, logged in"
            @click="toggleQr"
          >
            Show QR code
          </BaseButton>
        </template>
      </div>
    </div>
  </BaseCard>
</template>

<style scoped>
.sec-c-h{display:flex;align-items:baseline;gap:.75rem;padding:1rem 1.25rem;border-bottom:1px solid var(--line);flex-wrap:wrap}
.sec-c-h h2{margin:0;font-size:var(--t-lg);font-weight:600}
.sub,.small{font-size:var(--t-sm)}
.tiny{font-size:var(--t-xs)}
.left{color:var(--text)}
.acc{display:grid;grid-template-columns:minmax(0,1fr) 20rem;gap:2rem;padding:1.25rem}
.link{display:grid;grid-template-columns:9rem minmax(0,1fr) auto;gap:.75rem;align-items:center;padding:.65rem 0;border-bottom:1px solid var(--line)}
.link.cert{align-items:start;border:0}
.cert-l{padding-top:.2rem}
.cert-b{display:flex;flex-direction:column;gap:.5rem}
.lk{font-family:var(--f-mono);overflow-wrap:anywhere}
.fp{display:flex;flex-wrap:wrap;gap:.35rem .6rem;font-family:var(--f-mono);font-size:var(--t-sm)}
.fp span{padding:.1rem .3rem;border-radius:.25rem;background:var(--surface-2)}
.fp .faint{background:none;padding-left:0}
.qr-box{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.75rem;padding:1.1rem;border-radius:var(--r-lg);border:1px solid var(--line-2);background:var(--surface-2);min-height:20rem;text-align:center}
.qr-i{font-size:2.5rem;color:var(--text-3)}
.show{min-height:2.75rem}
.note{padding:.7rem .9rem;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line);font-size:var(--t-sm);color:var(--text-2);display:flex;gap:.6rem;align-items:flex-start}
.warn-note{margin-top:.5rem}
.warn-i{margin-top:.15rem;color:var(--wait)}
.err{margin:1rem 1.25rem;color:var(--fail)}
@media (max-width:1100px){.acc{grid-template-columns:1fr}}
</style>
