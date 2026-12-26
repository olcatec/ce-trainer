<script setup lang="ts">
import { computed } from 'vue'
import { mdiMedal, mdiMedalOutline, mdiChevronRight } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { CATEGORIES, progressOf, type Category } from '@/sim/cleaning/categories'
import type { Collection } from '@/sim/cleaning/collection'

const props = defineProps<{ book: Collection }>()
defineEmits<{ select: [name: Category] }>()
const groups = computed(() => CATEGORIES.map(name => progressOf(props.book, name)))
const earned = computed(() => groups.value.filter(item => item.complete).length)
</script>
<template>
  <div class="mb-3 flex items-center gap-3 rounded-xl bg-amber-50 p-3 text-amber-950">
    <SvgIcon :path="mdiMedal" :size="32" class="shrink-0 text-amber-600" />
    <div>
      <strong class="text-sm" data-testid="category-medals">{{
        t('メダル {n} / {total}', { n: earned, total: groups.length })
      }}</strong>
      <p class="text-xs">
        {{
          t(
            earned === groups.length
              ? '全カテゴリー制覇！'
              : 'カテゴリーの全機種を100%にすると、メダルを獲得できます。'
          )
        }}
      </p>
    </div>
  </div>
  <div class="grid grid-cols-2 gap-2">
    <button
      v-for="(group, i) in groups"
      :key="group.name"
      :data-testid="'category-' + i"
      class="flex flex-col justify-between gap-2 rounded-xl border p-2.5 text-left text-xs transition hover:border-sim-600 sm:p-3"
      :class="
        group.complete
          ? 'border-amber-400 bg-linear-to-br from-amber-50 to-amber-100 text-amber-950'
          : 'border-slate-200 bg-slate-50 text-slate-800'
      "
      @click="$emit('select', group.name)"
    >
      <span class="flex w-full items-center gap-1 font-bold sm:text-sm">
        <SvgIcon
          :path="group.complete ? mdiMedal : mdiMedalOutline"
          class="shrink-0"
          :class="group.complete ? 'text-amber-600' : 'text-sim-700'"
          :size="18"
        />
        {{ t(group.name)
        }}<SvgIcon :path="mdiChevronRight" :size="14" class="ml-auto hidden sm:block" />
      </span>
      <svg
        viewBox="0 0 100 4"
        preserveAspectRatio="none"
        class="h-1.5 w-full rounded-full bg-slate-200"
        aria-hidden="true"
      >
        <rect
          :width="(100 * group.collected) / group.total"
          height="4"
          :class="group.complete ? 'fill-amber-500' : 'fill-sim-500'"
        />
      </svg>
      <span class="flex w-full flex-wrap items-center justify-between gap-1 text-[11px]">
        <b class="tabular-nums">{{ group.collected }} / {{ group.total }}</b>
        <span :class="group.complete ? 'font-bold text-amber-900' : 'text-sim-800'">{{
          group.complete ? t('コンプリート') : t('あと{n}機種', { n: group.missing.length })
        }}</span>
      </span>
    </button>
  </div>
</template>
