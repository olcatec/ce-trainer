<script setup lang="ts">
import { mdiLightbulbOutline, mdiGestureSwipeHorizontal, mdiRotate3dVariant } from '@mdi/js'
import { t } from '@/i18n'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import type { Tip } from '@/sim/cleaning/tips'
defineProps<{ tip?: Tip; rush: boolean }>()
</script>
<template>
  <div
    class="flex min-w-0 items-center justify-center gap-1.5 px-1 text-xs text-sim-950 order-first portrait:min-h-10 sm:gap-2 lg:text-sm landscape:order-none landscape:flex-1 landscape:max-lg:text-[11px]"
    :class="rush ? 'portrait:flex-1' : 'portrait:basis-full'"
  >
    <template v-if="tip">
      <span
        class="flex shrink-0 items-center gap-1 rounded-full bg-sim-700 px-2 py-1 text-xs font-bold text-white landscape:max-lg:hidden"
        ><SvgIcon :path="mdiLightbulbOutline" :size="15" />{{
          t(tip.historyFor ? '機器の歴史' : 'Tips')
        }}</span
      >
      <span data-testid="tip" :data-tip="tip.id" class="leading-snug text-balance">{{
        t(tip.text)
      }}</span>
    </template>
    <b v-else-if="rush" class="text-center text-balance">{{ t('正面100%で次へ・1台100点') }}</b>
    <template v-else>
      <SvgIcon :path="mdiGestureSwipeHorizontal" :size="23" class="text-sim-700" />
      <b class="pointer-coarse:hidden">{{ t('左ドラッグで拭く') }}</b>
      <b class="hidden pointer-coarse:inline">{{ t('1本指でなぞって拭く') }}</b>
      <span
        v-if="!rush"
        class="flex items-center gap-1 border-l border-sim-700/25 pl-2 text-sim-800 pointer-coarse:hidden"
      >
        <SvgIcon :path="mdiRotate3dVariant" :size="19" />
        <span class="hidden sm:inline pointer-coarse:hidden">{{
          t('右ドラッグで回転・ホイールで拡大')
        }}</span>
        <span class="sm:hidden pointer-coarse:hidden">{{ t('右ドラッグで回転') }}</span>
      </span>
    </template>
  </div>
</template>
