<script setup lang="ts">
/** 症例ごとの星の地図(分類ごと)。押すとその症例を遊ぶ */
import { computed } from 'vue'
import { useT } from '@/i18n'
import type { CaseInfo, CategoryDef, SimProfile } from '@/gamification/profileTypes'

const props = defineProps<{
  categories: readonly CategoryDef[]
  cases: readonly CaseInfo[]
  simProfile: SimProfile
  /** 症例の名前(記録のページは遊んだ人に診断を出す) */
  label: (id: string) => string
  href: (id: string) => string
}>()
const t = useT()

const groups = computed(() =>
  props.categories
    .map(category => ({
      category,
      cases: props.cases
        .filter(item => item.category === category.id)
        .map(item => ({ ...item, progress: props.simProfile.cases[item.id] ?? null }))
    }))
    .filter(group => group.cases.length > 0)
)
const stars = (count: number) => '★'.repeat(count) + '☆'.repeat(3 - count)
const total = computed(() =>
  Object.values(props.simProfile.cases).reduce((sum, item) => sum + item.bestStars, 0)
)
</script>

<template>
  <section data-testid="records-star-map">
    <h2 class="text-lg font-bold">
      {{ t('症例ごとの星') }}
      <span class="font-num ml-1 text-sm font-medium text-slate-500 tabular-nums"
        >★ {{ total }} / {{ cases.length * 3 }}</span
      >
    </h2>
    <div v-for="group in groups" :key="group.category.id" class="mt-4">
      <p class="text-sm font-bold text-slate-600">{{ t(group.category.label) }}</p>
      <ul class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="item in group.cases" :key="item.id">
          <a
            :href="href(item.id)"
            class="flex h-full items-center gap-3 rounded-xl border p-3 hover:border-brand-500"
            :class="item.progress ? 'border-slate-200' : 'border-dashed border-slate-300'"
            :data-testid="`star-map-${item.id}`"
          >
            <span class="min-w-0 flex-1">
              <span class="font-num block text-xs text-slate-500">{{ item.id }}</span>
              <span
                class="block truncate text-sm"
                :class="item.progress ? 'text-slate-800' : 'text-slate-400'"
                >{{ item.progress ? label(item.id) : t('まだ練習していません') }}</span
              >
            </span>
            <span class="text-right">
              <span
                class="block text-base tracking-tight"
                :class="item.progress ? 'text-amber-400' : 'text-slate-300'"
                :aria-label="t('星 {stars} / 3', { stars: item.progress?.bestStars ?? 0 })"
                >{{ stars(item.progress?.bestStars ?? 0) }}</span
              >
              <span v-if="item.progress" class="font-num block text-xs text-slate-500">{{
                t('{count} 回', { count: item.progress.plays })
              }}</span>
            </span>
          </a>
        </li>
      </ul>
    </div>
  </section>
</template>
