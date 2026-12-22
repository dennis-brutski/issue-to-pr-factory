<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useNowWidth } from '../../composables/useNowWidth';

// The line on the left edge of the Now panel, its parent element. It changes the panel's width; the panel's style applies it.
const { width, setWidth, resetWidth } = useNowWidth();

const line = ref<HTMLElement>();
/** The panel's width and its limits, in pixels, as they are on the page. */
const size = ref({ now: 0, min: 0, max: 0, rem: 16 });
/** The pointer that drags the line, where it started and how wide the panel was then. */
const drag = ref<{ id: number; x: number; from: number } | null>(null);

/** Reads the panel's width and limits: 21rem to 70% of its card, the same as in NowReadout's style. */
function measure() {
  const panel = line.value?.parentElement;
  if (!panel?.parentElement) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const min = Math.round(21 * rem);
  const max = Math.max(min, Math.round(0.7 * panel.parentElement.clientWidth));
  size.value = { now: Math.min(max, Math.max(min, Math.round(panel.getBoundingClientRect().width))), min, max, rem };
}

/** Gives the panel a width within its limits. One it already has is not saved, so a mere click keeps the normal width. */
function resize(px: number) {
  measure();
  const { now, min, max } = size.value;
  const next = Math.min(max, Math.max(min, Math.round(px)));
  if (next !== now) setWidth(next);
}

function start(e: PointerEvent) {
  if (e.button !== 0 || drag.value) return;
  measure();
  line.value?.setPointerCapture(e.pointerId);
  drag.value = { id: e.pointerId, x: e.clientX, from: size.value.now };
}
function move(e: PointerEvent) {
  if (drag.value?.id === e.pointerId) resize(drag.value.from + drag.value.x - e.clientX);
}
function stop(e: PointerEvent) {
  if (drag.value?.id === e.pointerId) drag.value = null;
}
/** Stops the browser from dragging selected text along with the line: that would end the line's own drag. */
function noTextDrag(e: DragEvent) {
  if (drag.value) e.preventDefault();
}

function key(e: KeyboardEvent) {
  // With a modifier the arrows are the browser's: Alt+← goes back a page.
  if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  measure();
  resize(size.value.now + (e.key === 'ArrowLeft' ? size.value.rem : -size.value.rem));
}

watch(width, measure, { flush: 'post' });
const observer = new ResizeObserver(measure);
onMounted(() => {
  measure();
  // On the document: with selected text across the line, the event goes to the text, not to the line.
  document.addEventListener('dragstart', noTextDrag, true);
  const panel = line.value?.parentElement;
  if (panel?.parentElement) {
    observer.observe(panel);
    observer.observe(panel.parentElement);
  }
});
onUnmounted(() => {
  observer.disconnect();
  document.removeEventListener('dragstart', noTextDrag, true);
});
</script>

<template>
  <div
    ref="line"
    :class="['divider', drag && 'dragging']"
    role="separator"
    tabindex="0"
    aria-label="Width of the Now panel"
    aria-orientation="vertical"
    :aria-valuenow="size.now"
    :aria-valuemin="size.min"
    :aria-valuemax="size.max"
    title="Drag to resize, double-click for the normal width"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="stop"
    @pointercancel="stop"
    @lostpointercapture="stop"
    @dblclick="resetWidth"
    @keydown="key"
  />
</template>

<style scoped>
.divider{position:absolute;z-index:2;top:0;bottom:0;left:-.4rem;width:.8rem;cursor:col-resize;touch-action:none;user-select:none;outline:none}
.divider::after{content:"";position:absolute;top:0;bottom:0;left:calc(50% - 1.5px);width:2px;background:transparent;transition:background var(--d-fast)}
.divider:hover::after,.divider:focus-visible::after,.divider.dragging::after{background:var(--run)}
</style>
