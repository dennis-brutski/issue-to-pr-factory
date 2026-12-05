<!-- prototype: historySkelH (the table while the history loads; the page keeps its header and filters) -->
<script setup lang="ts">
import BaseCard from '../base/BaseCard.vue';

const WIDTHS = [70, 45, 85, 55, 65, 40, 75, 50];
const HEADS = ['Issue', 'Stage', 'Outcome', 'Sessions', 'Duration', 'Cost', 'Denied', 'When'];
// The right-aligned columns' placeholder widths, in rem.
const RIGHT = [1, 3, 3.5, 1, 3.5];
</script>

<template>
  <BaseCard
    class="tbl-wrap"
    aria-busy="true"
  >
    <span
      class="sr"
      role="status"
    >Loading…</span>
    <table aria-hidden="true">
      <thead>
        <tr>
          <th
            v-for="(h, i) in HEADS"
            :key="h"
            :class="{ r: i > 2 }"
          >
            {{ h }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(w, i) in WIDTHS"
          :key="i"
        >
          <td>
            <div class="ti">
              <span class="sk sk-tag" /><span
                class="sk sk-t"
                :style="{ width: `${w / 5}rem` }"
              />
            </div>
          </td>
          <td><span class="sk sk-chip" /></td>
          <td>
            <span
              class="sk"
              style="width:6rem"
            />
          </td>
          <td
            v-for="(r, j) in RIGHT"
            :key="j"
          >
            <span
              class="sk q r"
              :style="{ width: `${r}rem` }"
            />
          </td>
        </tr>
      </tbody>
    </table>
  </BaseCard>
</template>

<style scoped>
/* As HistoryPage's table. */
.tbl-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:var(--t-sm)}
th{text-align:left;font-size:var(--t-xs);letter-spacing:.06em;text-transform:uppercase;color:var(--text-3);font-weight:600;padding:.65rem .8rem;border-bottom:1px solid var(--line);white-space:nowrap}
th.r{text-align:right}
td{padding:.6rem .8rem;border-bottom:1px solid var(--line);white-space:nowrap;height:2.75rem}
tbody tr:last-child td{border-bottom:0}
.ti{display:flex;gap:.5rem;align-items:baseline;max-width:24rem}
</style>
