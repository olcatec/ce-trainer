<script setup lang="ts">
/** 弱いところ: 記録の項目ごとの正答率(低い順の棒。1 色で、数値の札を付ける) */
import { computed } from 'vue'
import { useT } from '@/i18n'
import type { SimGamification } from '@/gamification/types'
import type { Attempt } from '@/records/attempts'

const props = defineProps<{
  attempts: readonly Attempt[]
  gamification: SimGamification<never>
}>()
const t = useT()

const rows = computed(() => {
  const counts = new Map<string, { label: string; ok: number; total: number }>()
  for (const attempt of props.attempts) {
    if (attempt.sim !== props.gamification.sim) continue
    for (const [key, ok] of Object.entries(attempt.items ?? {})) {
      const label = props.gamification.itemLabel(key)
      if (!label) continue
      const entry = counts.get(label) ?? { label: t(label), ok: 0, total: 0 }
      entry.total++
      if (ok) entry.ok++
      counts.set(label, entry)
    }
  }
  return [...counts.values()]
    .map(entry => ({ ...entry, percent: Math.round((entry.ok / entry.total) * 100) }))
    .sort((a, b) => a.percent - b.percent || b.total - a.total)
})
</script>

<template>
  <section v-if="rows.length" data-testid="records-weak-points">
    <h2 class="text-lg font-bold">{{ t('項目ごとの正答率') }}</h2>
    <p class="mt-1 text-sm text-slate-500">{{ t('低い順。下の項目ほど得意です。') }}</p>
    <ul class="mt-3 space-y-2">
      <li
        v-for="row in rows"
        :key="row.label"
        class="grid grid-cols-[9rem_1fr_6rem] items-center gap-3 text-sm sm:grid-cols-[12rem_1fr_6rem]"
      >
        <span class="truncate text-slate-700">{{ row.label }}</span>
        <span class="h-3 overflow-hidden rounded-full bg-slate-100">
          <span
            class="block h-full rounded-full bg-brand-500"
            :style="{ width: `${Math.max(row.percent, 1)}%` }"
          ></span>
        </span>
        <span class="font-num text-right text-xs text-slate-600 tabular-nums"
          >{{ row.percent }} %({{ row.ok }}/{{ row.total }})</span
        >
      </li>
    </ul>
  </section>
</template>
