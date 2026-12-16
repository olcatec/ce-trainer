<script setup lang="ts">
/**
 * ゲームの帯(実機に無い操作なのでキャンバスの外。docs/specs/ventilator-screen.md「区画」)。
 * 経過時間・速さ(一時停止 / 1 倍 / 早送り)・所見へ・全画面・モニタの音のスイッチ(生体情報モニタのアラームの音。初めは切。useMonitorSound.ts)。
 * ボタンは指で押せるように 44 px 四方以上(スマホは 1 行に収まるよう余白を詰める)
 */
import {
  mdiFastForward,
  mdiFlagCheckered,
  mdiFullscreen,
  mdiFullscreenExit,
  mdiPause,
  mdiPlay,
  mdiVolumeHigh,
  mdiVolumeOff
} from '@mdi/js'
import { useWideLayout } from '@/components/ventilator/useWideLayout'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import type { Difficulty } from '@/gamification/difficulty'
import { useT, type MessageKey } from '@/i18n'
import { clock } from '@/sim/ventilator/screen/format'

defineProps<{
  /** シミュレーションの経過(ms) */
  elapsedMs: number
  speed: number
  fullscreen: boolean
  sound: boolean
  /** 結果を待って早送りしている */
  skipping: boolean
  /** 終わりへ進むボタンの文(症例は「所見へ」、基礎の課題は「終える」) */
  finishLabel?: MessageKey
  /** 症例の難易度(点の倍率。プレイ中も見せる) */
  difficulty?: Difficulty
}>()
const emit = defineEmits<{
  speed: [speed: number]
  findings: []
  fullscreen: []
  exitFullscreen: []
  sound: []
}>()

const t = useT()
const desktop = useWideLayout()
const SPEEDS: { speed: number; icon: string; label: MessageKey }[] = [
  { speed: 0, icon: mdiPause, label: '一時停止' },
  { speed: 1, icon: mdiPlay, label: '1 倍' },
  { speed: 4, icon: mdiFastForward, label: '早送り' }
]
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-1 rounded-lg bg-ink-900 px-1 py-1 text-white max-[380px]:gap-0.5 sm:gap-1.5 sm:px-2 lg:absolute lg:inset-x-3 lg:top-3 lg:z-30 lg:flex-nowrap lg:rounded-xl lg:border lg:border-white/15 lg:bg-ink-950/90 lg:shadow-lg lg:backdrop-blur-md"
    data-testid="vent-bar"
  >
    <!-- スマホは帯に余りが無いので、難易度の札(アイコンだけ)を時計の下に積む -->
    <span class="flex flex-col items-center gap-0.5 sm:flex-row sm:gap-1.5">
      <span
        class="min-w-12 font-mono text-base leading-tight font-bold tabular-nums"
        data-testid="vent-elapsed"
      >
        {{ clock(elapsedMs) }}
      </span>
      <DifficultyBadge
        v-if="difficulty"
        dark
        compact
        :multiplier="false"
        :difficulty="difficulty"
        class="max-sm:py-0"
      />
    </span>
    <span
      v-if="skipping"
      class="text-xs text-amber-300 lg:absolute lg:top-full lg:mt-1 lg:rounded-md lg:bg-ink-950/90 lg:px-3 lg:py-2"
      data-testid="vent-skipping"
    >
      {{ t('結果を待っています(早送り)') }}
    </span>
    <div class="flex gap-1" role="group" :aria-label="t('速さ')">
      <button
        v-for="item in SPEEDS"
        :key="item.speed"
        type="button"
        class="inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md px-2 text-xs font-bold"
        :class="speed === item.speed ? 'bg-teal-600' : 'bg-white/10 hover:bg-white/20'"
        :aria-pressed="speed === item.speed"
        :data-testid="`vent-speed-${item.speed}`"
        @click="emit('speed', item.speed)"
      >
        <SvgIcon :path="item.icon" :size="16" />
        <span class="hidden sm:inline">{{ t(item.label) }}</span>
        <span class="sr-only sm:hidden">{{ t(item.label) }}</span>
      </button>
    </div>
    <span class="flex-1 lg:hidden" />
    <div v-if="desktop" class="relative h-11 flex-1">
      <div class="absolute inset-x-0 top-0 mx-auto max-w-xl"><slot /></div>
    </div>
    <button
      type="button"
      class="inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md bg-white/10 px-2 text-xs hover:bg-white/20"
      :aria-pressed="sound"
      data-testid="vent-sound"
      @click="emit('sound')"
    >
      <SvgIcon :path="sound ? mdiVolumeHigh : mdiVolumeOff" :size="16" />
      <span class="hidden sm:inline">{{ sound ? t('モニタの音: 入') : t('モニタの音: 切') }}</span>
      <span class="sr-only sm:hidden">{{ sound ? t('モニタの音: 入') : t('モニタの音: 切') }}</span>
    </button>
    <button
      type="button"
      class="inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md bg-white/10 px-2 text-xs hover:bg-white/20"
      data-testid="vent-fullscreen"
      @click="fullscreen ? emit('exitFullscreen') : emit('fullscreen')"
    >
      <SvgIcon :path="fullscreen ? mdiFullscreenExit : mdiFullscreen" :size="16" />
      <span class="hidden sm:inline">{{
        fullscreen ? t('全画面を終える') : t('全画面で表示')
      }}</span>
      <span class="sr-only sm:hidden">{{
        fullscreen ? t('全画面を終える') : t('全画面で表示')
      }}</span>
    </button>
    <button
      type="button"
      class="inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md bg-teal-600 px-2 text-xs font-bold hover:bg-teal-500 sm:px-3"
      data-testid="vent-to-findings"
      @click="emit('findings')"
    >
      <SvgIcon class="max-[380px]:hidden" :path="mdiFlagCheckered" :size="16" />
      {{ t(finishLabel ?? '所見へ') }}
    </button>
  </div>
  <!-- スマホでは患者の札と案内のボタンを横に並べる。PC の案内は病室に重ねる。 -->
  <div
    class="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 empty:hidden lg:contents"
  >
    <slot v-if="!desktop" />
    <slot name="guide" />
  </div>
</template>
