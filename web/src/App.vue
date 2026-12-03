<!-- prototype: none; a temporary page that shows the base parts until the shell replaces it -->
<script setup lang="ts">
import AppIcon from './components/base/AppIcon.vue';
import BaseButton from './components/base/BaseButton.vue';
import BaseCard from './components/base/BaseCard.vue';
import BaseChip from './components/base/BaseChip.vue';
import BasePill from './components/base/BasePill.vue';
import IssueTag from './components/base/IssueTag.vue';
import StatusDot from './components/base/StatusDot.vue';
import { type IconName, icons } from './components/base/icons';

const iconNames = Object.keys(icons) as IconName[];

function pick(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme;
}
</script>

<template>
  <main class="show">
    <h1>Cockpit</h1>
    <div class="row">
      <BaseButton
        size="sm"
        data-theme-pick="light"
        @click="pick('light')"
      >
        <AppIcon name="sun" />Light
      </BaseButton>
      <BaseButton
        size="sm"
        data-theme-pick="dark"
        @click="pick('dark')"
      >
        <AppIcon name="moon" />Dark
      </BaseButton>
    </div>
    <BaseCard class="pad">
      <div class="lbl">
        Buttons
      </div>
      <div class="row">
        <BaseButton>Default</BaseButton>
        <BaseButton variant="primary">
          <AppIcon name="check" />Approve
        </BaseButton>
        <BaseButton variant="stop">
          <AppIcon name="stop" />Stop
        </BaseButton>
        <BaseButton variant="danger">
          Stop the run
        </BaseButton>
        <BaseButton variant="ghost">
          Cancel
        </BaseButton>
        <BaseButton size="sm">
          Small
        </BaseButton>
        <BaseButton
          size="icon"
          aria-label="Copy"
        >
          <AppIcon name="copy" />
        </BaseButton>
        <BaseButton
          variant="primary"
          disabled
        >
          Disabled
        </BaseButton>
      </div>
      <div class="lbl">
        Chips and pills
      </div>
      <div class="row">
        <BaseChip>implement</BaseChip>
        <BaseChip kind="factory">
          setup
        </BaseChip>
        <BaseChip kind="running">
          review
        </BaseChip>
        <BasePill tone="run">
          running
        </BasePill>
        <BasePill tone="done">
          merged
        </BasePill>
        <BasePill tone="wait">
          waits
        </BasePill>
        <BasePill tone="fail">
          failed
        </BasePill>
        <BasePill tone="draft">
          draft
        </BasePill>
        <BasePill tone="idle">
          idle
        </BasePill>
      </div>
      <div class="lbl">
        Dots and issues
      </div>
      <div class="row">
        <StatusDot />
        <StatusDot tone="run" />
        <StatusDot tone="done" />
        <StatusDot tone="wait" />
        <StatusDot tone="fail" />
        <StatusDot live />
        <IssueTag
          v-for="n in 6"
          :key="n"
          :issue="406 + n"
        />
        <IssueTag
          :issue="412"
          big
        />
      </div>
      <div class="lbl">
        Icons
      </div>
      <div class="row dim">
        <AppIcon
          v-for="name in iconNames"
          :key="name"
          :name="name"
        />
      </div>
    </BaseCard>
  </main>
</template>

<style scoped>
.show{padding:1.25rem 1.5rem;display:flex;flex-direction:column;gap:1rem}
.pad{padding:1rem;display:flex;flex-direction:column;gap:.6rem}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem}
</style>
