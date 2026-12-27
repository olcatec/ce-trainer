<script setup lang="ts">
import {
  mdiLightbulbOutline,
  mdiLightningBolt,
  mdiGestureSwipeHorizontal,
  mdiRotate3dVariant
} from '@mdi/js'
import { t } from '@/i18n'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import type { Tip } from '@/sim/cleaning/tips'
defineProps<{ tip?: Tip; rush: boolean; waiting: boolean; best: number }>()
</script>
<template>
  <div
    class="pointer-events-none z-10 mt-16 flex h-12 shrink-0 items-center justify-center md:mt-2 [@media(min-width:540px)_and_(max-height:500px)_and_(min-aspect-ratio:3/2)]:mt-2"
    :class="
      rush
        ? 'md:ml-80 md:mr-26 [@media(min-width:540px)_and_(max-height:500px)_and_(min-aspect-ratio:3/2)]:ml-36 [@media(min-width:540px)_and_(max-height:500px)_and_(min-aspect-ratio:3/2)]:mr-26'
        : 'md:ml-42 md:mr-60 [@media(min-width:540px)_and_(max-height:500px)_and_(min-aspect-ratio:3/2)]:ml-32 [@media(min-width:540px)_and_(max-height:500px)_and_(min-aspect-ratio:3/2)]:mr-52'
    "
  >
    <div
      class="flex min-w-0 max-w-3xl items-center justify-center gap-2 rounded-2xl border border-white bg-white/95 px-2 py-1.5 text-xs text-sim-950 shadow-sm sm:px-3 lg:text-sm landscape:max-lg:text-[11px]"
    >
      <template v-if="tip">
        <span
          class="flex shrink-0 items-center gap-1 rounded-full bg-sim-700 px-2 py-1 text-xs font-bold text-white max-[360px]:hidden landscape:max-lg:hidden"
          ><SvgIcon :path="mdiLightbulbOutline" :size="15" />{{
            t(tip.historyFor ? '機器の歴史' : 'Tips')
          }}</span
        >
        <span data-testid="tip" :data-tip="tip.id" class="leading-snug text-balance">{{
          t(tip.text)
        }}</span>
      </template>
      <template v-else-if="rush">
        <b class="text-center text-balance">{{ t('正面100%で次へ・1台100点') }}</b>
        <div
          v-if="waiting"
          class="shrink-0 border-l border-sim-700/25 pl-2 text-right text-xs font-bold text-ink-950 sm:text-sm"
        >
          <span class="flex items-center gap-1">
            <SvgIcon :path="mdiLightningBolt" :size="17" class="text-amber-600" />
            {{ t('60秒の返却ラッシュ') }}
          </span>
          <small v-if="best" class="text-sim-800">{{ t('ベスト {n}点', { n: best }) }}</small>
        </div>
      </template>
      <template v-else>
        <SvgIcon :path="mdiGestureSwipeHorizontal" :size="23" class="text-sim-700" />
        <b class="pointer-coarse:hidden">{{ t('左ドラッグで拭く') }}</b>
        <b class="hidden pointer-coarse:inline">{{ t('1本指でなぞって拭く') }}</b>
        <span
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
  </div>
</template>
