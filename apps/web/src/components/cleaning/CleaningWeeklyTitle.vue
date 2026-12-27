<script setup lang="ts">
import { computed } from 'vue'
import { mdiSealVariant, mdiChevronDown } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { WEEKLY_TITLES, weeklyTitle } from '@/sim/cleaning/rankAwards'
import type { Standings } from '@/sim/cleaning/useStandings'
const props = defineProps<{ board: Standings }>()
const title = computed(() => weeklyTitle(props.board))
</script>
<template>
  <details v-if="title" class="group mt-2 border-t border-white/20 text-xs">
    <summary
      class="flex min-h-10 cursor-pointer list-none items-center gap-1.5 pt-2 font-bold marker:hidden [&::-webkit-details-marker]:hidden"
    >
      <SvgIcon :path="mdiSealVariant" :size="19" class="text-amber-300" />
      <span class="text-indigo-100">{{ t('今週の称号') }}</span>
      <span class="grow text-sm text-amber-200" data-testid="weekly-title">{{
        t(title.label)
      }}</span>
      <SvgIcon :path="mdiChevronDown" :size="17" class="group-open:rotate-180" />
    </summary>
    <p class="mb-2 text-indigo-100">
      {{ t('今週の順位に応じて変わります。月曜0時にリセットします。') }}
    </p>
    <ul class="space-y-1">
      <li
        v-for="item in WEEKLY_TITLES"
        :key="item.label"
        class="flex flex-wrap justify-between gap-1 rounded-lg px-2 py-1"
        :class="item === title && 'bg-white/15 font-bold text-amber-100'"
      >
        <span>{{ t(item.label) }}</span><span>{{ t(item.rule) }}</span>
      </li>
    </ul>
  </details>
</template>
