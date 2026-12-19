<script setup lang="ts">
/**
 * 結果の画面の見直しの、画像に添える操作(全画面でも同じ)。
 * 画像は中央の正方形(CathReview)。上の操作はそのすぐ上、下の操作はすぐ下に置く(縦長のスマホで指が届きやすい)。
 * スマホの通常表示では親のグリッドで上下の操作に必要な高さを取る。PC と全画面では余白が足りないと画像に重なる。
 * 並べて表示(split。PC だけ)では、左に冠動脈 3D・右に透視の 2 つの正方形を並べ、両方の操作を出す。
 * 上: 並べて表示・冠動脈 3D・透視の切り替え・操作を隠す・全画面/角度と左右の冠動脈(透視)/表示の切り替え(3D)。
 * 下: ジョイパッド・凡例(3D)・角度のボタン(病変がよく見える角度が先)・PC はスライダー。
 * 重ねた層は指やマウスを通し(画像のドラッグのため)、ボタンなどだけが受ける
 */
import {
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiFullscreen,
  mdiFullscreenExit,
  mdiMagnifyMinusOutline,
  mdiMagnifyPlusOutline,
  mdiPound,
  mdiSourceBranch
} from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import { STANDARD_VIEWS } from '@/sim/cath/quiz/angleControl'
import type { CathView } from '@/sim/cath/quiz/caseDoc'
import { ZOOM_RANGE } from '@/sim/cath/review/coronaryModel3d'
import type { VesselFocus } from '@/sim/cath/review/vesselFocus'
import RotationHint from '@/components/cath/RotationHint.vue'
import VesselFocusBar from '@/components/cath/VesselFocusBar.vue'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { CathApproach as Approach } from '@/components/cath/play/useCathApproach'
import CathApproach from '@/components/cath/CathApproach.vue'
import CinePlaybackControls from '@/components/cath/CinePlaybackControls.vue'
import AngleSliders from './AngleSliders.vue'
import JoyPad from './JoyPad.vue'

/** split は、冠動脈 3D(左)と透視(右)を並べる(PC だけ) */
export type ReviewMode = 'split' | '3d' | 'xray'
export type ReviewToggle = 'mainOnly' | 'numbers'

const props = defineProps<{
  mode: ReviewMode
  ready: boolean
  segments: string[]
  selected: number
  angles: CarmAngles
  vessel: VesselName
  /** 病変がよく見える角度(mark は印。省くと ★) */
  views: (CathView & { note?: string; mark?: string })[]
  zoom: number
  toggles: Record<ReviewToggle, boolean>
  full: boolean
  wide: boolean
  hidden: boolean
}>()
const emit = defineEmits<{
  mode: [mode: ReviewMode]
  step: [direction: -1 | 1]
  lesion: [index: number]
  vessel: [vessel: VesselName]
  zoom: [delta: number]
  toggle: [key: ReviewToggle]
  fullscreen: []
  hide: []
  goTo: [view: CarmAngles & { vessel?: VesselName }]
  pad: [x: number, y: number]
  angles: [angles: CarmAngles]
}>()
const approach = defineModel<Approach>('approach', { required: true })
const focus = defineModel<VesselFocus>('focus', { required: true })
const paused = defineModel<boolean>('paused', { required: true })
const t = useT()

const _MODES: { value: ReviewMode; label: MessageKey }[] = [
  { value: 'split', label: '並べて表示' },
  { value: '3d', label: '冠動脈 3D' },
  { value: 'xray', label: '透視' }
]
/** 並べて表示は、横に広い画面だけ */
const modes = computed(() => _MODES.filter(item => item.value !== 'split' || props.wide))
/** 冠動脈 3D・透視を出しているか(並べて表示では両方) */
const has3d = computed(() => props.mode !== 'xray')
const hasXray = computed(() => props.mode !== '3d')
const split = computed(() => props.mode === 'split')
/** 正方形の 1 辺(並べて表示では幅の半分まで)。上下の操作は、正方形の外の余白に置く */
const square = computed(() => (split.value ? 'min(50cqw, 100cqh)' : 'min(100cqw, 100cqh)'))
const margin = computed(() => ({ minHeight: `calc((100cqh - ${square.value}) / 2)` }))
const TOGGLES: { key: ReviewToggle; icon: string; label: MessageKey; title: MessageKey }[] = [
  { key: 'mainOnly', icon: mdiSourceBranch, label: '主要血管', title: '主要血管のみ表示' },
  { key: 'numbers', icon: mdiPound, label: '番号', title: '区域の番号を表示' }
]

const isAt = (view: CarmAngles) =>
  props.angles.lao === view.lao && props.angles.cranial === view.cranial
/** 病変がよく見える角度(いま見ている側に合うもの) */
const atCaseView = (view: CathView) =>
  isAt(view) && (!hasXray.value || props.vessel === view.vessel)
const note = computed(() => props.views.find(view => atCaseView(view))?.note ?? '')
const padSize = computed(() => (props.full ? 132 : props.wide ? 108 : 96))

const GLASS = 'pointer-events-auto bg-slate-900/60 backdrop-blur-sm'
/** スマホの枠(全画面でないとき)では、ボタンを小さくする */
const compact = computed(() => !props.wide && !props.full)
const iconSize = computed(() => (compact.value ? 16 : 18))
const tool = (on: boolean) => [
  'pointer-events-auto flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 font-bold backdrop-blur-sm transition disabled:opacity-40',
  compact.value ? 'w-11 py-1 text-[9px]' : 'w-14 py-1.5 text-[10px] max-[370px]:w-11',
  on ? 'bg-teal-500/85 text-white' : 'bg-slate-900/60 text-white/85 hover:bg-slate-800/80'
]
const chip = (on: boolean, caseView = false) => [
  'pointer-events-auto shrink-0 rounded-md border px-2 py-1 text-[11px] font-bold whitespace-nowrap backdrop-blur-sm transition',
  on
    ? 'border-teal-300 bg-teal-500/85 text-white'
    : caseView
      ? 'border-yellow-300/70 bg-slate-900/60 text-yellow-100 hover:bg-slate-800/80'
      : 'border-white/25 bg-slate-900/60 text-white/90 hover:bg-slate-800/80'
]
</script>

<template>
  <div
    class="pointer-events-none text-white"
    :class="compact ? 'contents' : 'absolute inset-0 z-20 [container-type:size]'"
    data-testid="cath-review-overlay"
  >
    <div
      :class="compact ? 'row-start-1' : 'absolute inset-x-0 top-0 flex flex-col justify-end'"
      :style="compact ? undefined : margin"
    >
      <div class="space-y-1.5 p-2" data-testid="cath-review-top">
        <div class="flex flex-wrap items-center gap-2 max-[370px]:gap-1">
          <div :class="[GLASS, 'flex w-fit shrink-0 rounded-lg p-0.5']" role="tablist">
            <button
              v-for="item in modes"
              :key="item.value"
              type="button"
              role="tab"
              :aria-selected="mode === item.value"
              :class="[
                'rounded-md px-3 py-1 text-xs font-bold transition max-[370px]:px-2',
                mode === item.value ? 'bg-teal-500 text-white' : 'text-white/80 hover:bg-white/10'
              ]"
              :data-testid="`cath-review-${item.value}`"
              @click="emit('mode', item.value)"
            >
              {{ t(item.label) }}
            </button>
          </div>
          <CathApproach
            v-if="!hidden && hasXray"
            v-model="approach"
            class="pointer-events-auto"
            dark
          />
          <span class="flex-1" />
          <button
            type="button"
            :class="[tool(false), 'h-8']"
            :aria-label="hidden ? t('操作を表示') : t('操作を隠す')"
            :title="hidden ? t('操作を表示') : t('操作を隠す')"
            data-testid="cath-review-hide"
            @click="emit('hide')"
          >
            <SvgIcon :path="hidden ? mdiEyeOutline : mdiEyeOffOutline" :size="iconSize" />
          </button>
          <button
            type="button"
            :class="[tool(full), 'h-8']"
            :aria-label="full ? t('全画面を終える') : t('全画面で表示')"
            :title="full ? t('全画面を終える') : t('全画面で表示')"
            data-testid="cath-review-fullscreen"
            @click="emit('fullscreen')"
          >
            <SvgIcon :path="full ? mdiFullscreenExit : mdiFullscreen" :size="iconSize" />
          </button>
        </div>
        <div v-if="segments.length > 1 && !hidden" class="flex flex-wrap justify-center gap-1">
          <button
            v-for="(segment, index) in segments"
            :key="segment"
            type="button"
            :aria-pressed="index === selected"
            :data-testid="'cath-review-target-' + segment"
            class="pointer-events-auto rounded-lg bg-slate-900/80 px-3 py-1 text-xs font-bold text-white ring-1 ring-white/30 aria-pressed:bg-yellow-300 aria-pressed:text-slate-900"
            @click="emit('lesion', index)"
          >
            {{ t('病変 {number}', { number: index + 1 }) }} · #{{ segment }}
          </button>
        </div>
        <!-- 並べて表示では 1 段: 3D の表示の切り替え(左の画像の上)・角度・左右の冠動脈(右の画像の上) -->
        <div class="flex flex-wrap items-center gap-2 max-[370px]:gap-1">
          <p
            :class="[
              'font-num flex-1 px-0.5 text-sm font-bold whitespace-nowrap text-white/90 max-[440px]:text-xs max-[350px]:text-[11px]',
              split ? 'order-2 text-center' : 'order-1'
            ]"
            data-testid="cath-review-angle"
          >
            {{ angleLabel(angles)
            }}<span
              v-if="hasXray"
              :class="{ 'max-[440px]:sr-only': !hidden && paused, 'max-[370px]:sr-only': !hidden }"
            >
              · {{ vessel === 'lca' ? 'LCA' : 'RCA' }}</span
            >
          </p>
          <div v-if="!hidden && hasXray" class="order-3 flex shrink-0">
            <CinePlaybackControls
              v-model="paused"
              :icon-only="!wide"
              :disabled="!ready"
              data-testid="cath-review-pause"
              @step="direction => emit('step', direction)"
            />
          </div>
          <div
            v-if="!hidden && hasXray"
            class="order-3 flex shrink-0 gap-1"
            role="radiogroup"
            :aria-label="t('造影する冠動脈')"
          >
            <button
              v-for="item in ['lca', 'rca'] as const"
              :key="item"
              type="button"
              role="radio"
              :aria-checked="vessel === item"
              :class="[
                tool(vessel === item),
                'font-num h-9 text-xs max-[440px]:max-w-11 max-[370px]:max-w-9'
              ]"
              :data-testid="`cath-review-vessel-${item}`"
              @click="emit('vessel', item)"
            >
              {{ item === 'lca' ? 'LCA' : 'RCA' }}
            </button>
          </div>
          <div
            v-if="!hidden && has3d"
            :class="[
              'flex flex-wrap gap-1',
              split ? 'order-1 shrink-0' : 'order-4 basis-full justify-end'
            ]"
          >
            <button
              v-for="item in TOGGLES"
              :key="item.key"
              type="button"
              :class="tool(toggles[item.key])"
              :aria-pressed="toggles[item.key]"
              :aria-label="t(item.title)"
              :title="t(item.title)"
              :data-testid="`cath-review-${item.key}`"
              @click="emit('toggle', item.key)"
            >
              <SvgIcon :path="item.icon" :size="iconSize" />
              {{ t(item.label) }}
            </button>
            <button
              type="button"
              :class="tool(false)"
              :disabled="zoom >= ZOOM_RANGE[1]"
              :aria-label="segments.length ? t('責任病変に近づける') : t('拡大')"
              :title="segments.length ? t('責任病変に近づける') : t('拡大')"
              data-testid="cath-review-zoom-in"
              @click="emit('zoom', 1)"
            >
              <SvgIcon :path="mdiMagnifyPlusOutline" :size="iconSize" />
              {{ t('拡大') }}
            </button>
            <button
              type="button"
              :class="tool(false)"
              :disabled="zoom <= ZOOM_RANGE[0]"
              :aria-label="t('離す')"
              :title="t('離す')"
              @click="emit('zoom', -1)"
            >
              <SvgIcon :path="mdiMagnifyMinusOutline" :size="iconSize" />
              {{ t('縮小') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
      :class="
        compact ? 'row-start-3 min-w-0' : 'absolute inset-x-0 bottom-0 flex flex-col justify-start'
      "
      :style="compact ? undefined : margin"
    >
      <div
        v-if="!hidden"
        class="relative flex items-end gap-2 bg-gradient-to-t from-black/75 via-black/40 to-transparent p-2"
        data-testid="cath-review-bottom"
      >
        <RotationHint v-if="has3d && !wide" class="bottom-full mb-1" />
        <JoyPad
          class="pointer-events-auto"
          overlay
          :size="padSize"
          @move="(x, y) => emit('pad', x, y)"
        />
        <div class="min-w-0 flex-1 space-y-1.5">
          <p
            v-if="note"
            class="w-fit max-w-full rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-yellow-100"
            data-testid="cath-review-note"
          >
            {{ note }}
          </p>
          <div
            v-if="has3d"
            data-testid="cath-review-legend"
            class="flex flex-wrap items-center gap-1"
          >
            <VesselFocusBar v-model="focus" />
            <span
              v-if="segments.length === 1"
              class="flex items-center gap-1 rounded bg-slate-900/70 px-1 py-0.5 text-[10px] font-bold"
            >
              <span class="h-2 w-2 rounded-full bg-yellow-300" />{{ t('責任病変') }}
            </span>
          </div>
          <div
            :class="[
              'flex gap-1',
              full && wide ? 'flex-wrap' : 'overflow-x-auto [scrollbar-width:none]'
            ]"
            role="group"
            :aria-label="t('角度を選ぶ')"
          >
            <button
              v-for="(view, index) in views"
              :key="`case-${index}`"
              type="button"
              :class="chip(atCaseView(view), true)"
              :title="view.note"
              data-testid="cath-review-view"
              @click="emit('goTo', view)"
            >
              <span class="font-num"
                >{{ view.mark ?? '★' }} {{ view.vessel === 'lca' ? 'LCA' : 'RCA' }}
                {{ angleLabel(view) }}</span
              >
            </button>
            <button
              v-for="view in STANDARD_VIEWS[vessel]"
              :key="view.label"
              type="button"
              :title="t(view.shows)"
              :class="chip(isAt(view.angles))"
              @click="emit('goTo', view.angles)"
            >
              <span class="font-num">{{ view.label }}</span>
            </button>
          </div>
          <AngleSliders
            v-if="wide"
            overlay
            class="pointer-events-auto"
            :angles="angles"
            @change="next => emit('angles', next)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
