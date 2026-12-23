<script setup lang="ts">
/** レベル・称号と、次のレベルまでの棒(結果の画面と記録のページ) */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { levelProgress, titleOf } from '@/gamification/level'

const props = defineProps<{ xp: number }>()
const t = useT()
const progress = computed(() => levelProgress(props.xp))
const ratio = computed(() =>
  progress.value.span === null ? 1 : progress.value.into / progress.value.span
)
</script>

<template>
  <div data-testid="level-bar" :data-level="progress.level">
    <div class="flex items-baseline gap-2">
      <span class="font-num text-2xl font-bold text-slate-900">Lv {{ progress.level }}</span>
      <span class="text-sm font-bold text-brand-700">{{ t(titleOf(progress.level)) }}</span>
      <span class="font-num ml-auto text-xs text-slate-500 tabular-nums">
        {{
          progress.span === null
            ? t('{xp} XP(最高のレベル)', { xp: xp.toLocaleString('ja-JP') })
            : t('次の Lv まで {rest} XP', {
                rest: (progress.span - progress.into).toLocaleString('ja-JP')
              })
        }}
      </span>
    </div>
    <div
      class="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100"
      role="progressbar"
      :aria-valuenow="Math.round(ratio * 100)"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-label="t('次のレベルまで')"
    >
      <div
        class="h-full rounded-full bg-brand-500 transition-[width] duration-700"
        :style="{ width: `${Math.max(2, ratio * 100)}%` }"
      ></div>
    </div>
  </div>
</template>
