<script setup lang="ts">
/** バッジの一覧。取ったものは色と取った日、まだのものは灰色と取り方 */
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import { allBadges, badgeHint, badgeLabel } from '@/gamification/badgeCatalog'

const props = defineProps<{ owned: Readonly<Record<string, string>> }>()
const t = useT()

const badges = computed(() =>
  allBadges().map(def => ({
    id: def.id,
    icon: def.icon,
    label: badgeLabel(def, t),
    hint: badgeHint(def, t),
    day: props.owned[def.id] ?? null
  }))
)
/** 2026-12-11 → 2026/12/11 */
const _short = (day: string) => day.replaceAll('-', '/')
const count = computed(() => badges.value.filter(badge => badge.day).length)
</script>

<template>
  <section data-testid="records-badges">
    <h2 class="text-lg font-bold">
      {{ t('バッジ') }}
      <span class="font-num ml-1 text-sm font-medium text-slate-500 tabular-nums"
        >{{ count }} / {{ badges.length }}</span
      >
    </h2>
    <ul class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      <li
        v-for="badge in badges"
        :key="badge.id"
        class="flex items-start gap-2 rounded-xl border p-3"
        :class="badge.day ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-slate-50'"
        :data-testid="`badge-${badge.id}`"
        :data-owned="String(Boolean(badge.day))"
      >
        <span
          class="grid size-9 shrink-0 place-items-center rounded-full"
          :class="badge.day ? 'bg-amber-400 text-white' : 'bg-slate-200 text-slate-400'"
        >
          <SvgIcon :path="badge.icon" :size="20" />
        </span>
        <span class="min-w-0">
          <span
            class="block text-sm leading-snug font-bold"
            :class="badge.day ? 'text-slate-900' : 'text-slate-500'"
            >{{ badge.label }}</span
          >
          <span class="mt-0.5 block text-xs leading-snug text-slate-500">{{
            badge.day ? t('{day} に取得', { day: _short(badge.day) }) : badge.hint
          }}</span>
        </span>
      </li>
    </ul>
  </section>
</template>
