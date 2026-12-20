<script setup lang="ts">
/**
 * 結果の画面の見直し: 冠動脈を強調した 3D と、透視(造影)を切り替えて見る。角度は両方で同じ(3D は透視と同じ向き)。
 * PC(幅 1024 px 以上)では、既定で 2 つを左右に並べる(左が 3D・右が透視。2026-12-14 オーナー依頼)。
 * スマホの通常表示では操作を画像の上下に分け、PC と全画面では画像と同じ枠に重ねる(ReviewOverlay)。
 * 全画面にできる。角度: 画像のドラッグ(2 本指・マウス)・画像を選んで矢印キー・ジョイパッド・スライダー。
 * 3D はピンチと PC のホイールで近づける・離す
 * 透視は見えている間だけ描く(画面の外や 3D のときは止める。初めて透視を出したときに作る)。
 * 透視のキャンバスは、表示を切り替えても作り直さない(場面がキャンバスに結び付いているため。v-show で隠すだけ)
 */
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  type ComponentPublicInstance
} from 'vue'
import type { VesselFocus } from '@/sim/cath/review/vesselFocus'
import PatientDirections from '@/components/cath/PatientDirections.vue'
import { useT } from '@/i18n'
import { roundAngles } from '@/sim/cath/quiz/angleControl'
import { ZOOM_RANGE } from '@/sim/cath/review/coronaryModel3d'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import CoronaryView from './CoronaryView.vue'
import ReviewOverlay, { type ReviewMode, type ReviewToggle } from './ReviewOverlay.vue'
import { useAngleInput } from './useAngleInput'
import { useCathScene } from './useCathScene'
import { useViewerFullscreen } from './useViewerFullscreen'
import { useViewerGestures } from './useViewerGestures'
import type { VesselName } from '@/sim/cath/aortaCore'
import type { RankedView } from '@/sim/cath/quiz/bestViews'
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { caseBestViews } from '@/sim/cath/quiz/caseViews'

const props = defineProps<{ doc: CathCaseDoc; quick?: boolean }>()
const t = useT()

const _wideQuery = window.matchMedia('(min-width: 1024px)')
const wide = ref(_wideQuery.matches)
// クイック判定は出題と同じ幅で並べる。通常版はタッチ端末での同時描画を避けるためマウスの PC だけ。
const selectedMode = ref<ReviewMode>(
  props.quick || (wide.value && window.matchMedia('(pointer: fine)').matches) ? 'split' : '3d'
)
const mode = computed<ReviewMode>(() =>
  !wide.value && selectedMode.value === 'split' ? '3d' : selectedMode.value
)
const split = computed(() => mode.value === 'split')
const visible = ref(true)
const canvas = ref<HTMLCanvasElement | null>(null)
const viewer = ref<HTMLElement | null>(null)
const drag = ref<HTMLElement | null>(null)
const fullscreen = useViewerFullscreen()
const scene = useCathScene(
  canvas,
  props.doc,
  computed(() => mode.value !== '3d' && (visible.value || fullscreen.active.value)),
  props.doc.debrief.views[0] ?? props.doc.start
)
const { angles, vessel, state } = scene
const shown = computed(() => roundAngles(angles))
const input = useAngleInput(angles, () => true)
const zoom = ref(1)
const _zoomControl = {
  get: () => zoom.value,
  set: (next: number) => (zoom.value = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], next)))
}
const square3d = ref<HTMLElement | null>(null)
/** 近づける・離すは 3D だけ。並べて表示では、指やマウスが 3D の上にあるときだけ */
function _zoomAt(x: number, y: number) {
  if (mode.value === 'xray') return null
  if (mode.value === '3d') return _zoomControl
  const rect = square3d.value?.getBoundingClientRect()
  return rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    ? _zoomControl
    : null
}
const hidden = ref(false)
const focus = ref<VesselFocus>(null)
const model3d = ref<ComponentPublicInstance<{
  pickGroup(x: number, y: number): VesselFocus
}> | null>(null)
const gestures = useViewerGestures(drag, angles, {
  zoomAt: _zoomAt,
  onTap: (x, y) => {
    const rect = square3d.value?.getBoundingClientRect()
    if (!rect || hidden.value) return
    const group = model3d.value?.pickGroup(x - rect.left, y - rect.top)
    if (group) focus.value = focus.value === group ? null : group
  }
})
const toggles = reactive<Record<ReviewToggle, boolean>>({
  mainOnly: false,
  numbers: true
})
/** 遊んだパターンの形で選んだ、病変がよく見える角度(症例に書いた角度は「解説」として後ろに残す) */
const selectedLesion = ref(0)
const best = shallowRef<RankedView[]>([])
const views = computed(() => [
  ...best.value.map(view => ({
    vessel: view.vessel,
    lao: view.lao,
    cranial: view.cranial,
    note: t('この形で病変がよく見える角度(病変の写る長さ {pct} %)', {
      pct: Math.round(view.foreshortening * 100)
    })
  })),
  ...props.doc.debrief.views.map(view => ({ ...view, mark: t('解説') }))
])

const _onWide = () => {
  wide.value = _wideQuery.matches
  // 通常版は狭くなったときに 3D に切り替え、クイック判定は幅を戻すと再び並べる。
  if (!props.quick && !wide.value && selectedMode.value === 'split') selectedMode.value = '3d'
}
/** 正方形の 1 辺(並べて表示では、幅の半分まで) */
const _square = computed(() => (split.value ? 'min(50cqw, 100cqh)' : 'min(100cqw, 100cqh)'))
const paneStyle = computed(() => ({ width: _square.value }))
let _observer: IntersectionObserver | null = null

function goTo(view: CarmAngles & { vessel?: VesselName }): void {
  Object.assign(angles, { lao: view.lao, cranial: view.cranial })
  if (view.vessel) scene.setVessel(view.vessel)
}
/** ボタンは 1.5 倍ずつ */
const step = (delta: number) => _zoomControl.set(zoom.value * 1.5 ** delta)

function toggleFullscreen(): void {
  fullscreen.toggle()
  // 全画面でも矢印キーが効くよう、画像に入力を向ける
  viewer.value?.focus({ preventScroll: true })
}

/** 病変がよく見える角度を、遊んだパターンの木から選ぶ。まだ角度を動かしていなければ、1 つ目へ移る */
let _disposed = false
async function _rankViews(index = 0): Promise<void> {
  if (index !== selectedLesion.value) {
    selectedLesion.value = index
    focus.value = null
    toggles.mainOnly = false
    best.value = []
  }
  const start = { ...angles }
  const ranked = await caseBestViews(props.doc, index)
  if (_disposed || selectedLesion.value !== index) return
  best.value = ranked
  const first = best.value[0]
  if (first && angles.lao === start.lao && angles.cranial === start.cranial) goTo(first)
}

onMounted(() => {
  void _rankViews()
  _wideQuery.addEventListener('change', _onWide)
  _observer = new IntersectionObserver(([entry]) => (visible.value = !!entry?.isIntersecting))
  if (viewer.value) _observer.observe(viewer.value)
})
onBeforeUnmount(() => {
  _disposed = true
  _wideQuery.removeEventListener('change', _onWide)
  _observer?.disconnect()
})
</script>

<template>
  <section class="mt-5 space-y-2" data-testid="cath-review">
    <h3 class="text-sm font-bold text-slate-700 max-sm:px-3">{{ t('冠動脈の 3D と透視') }}</h3>
    <div
      ref="viewer"
      :class="[
        'overflow-hidden bg-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
        fullscreen.active.value
          ? 'fixed inset-0 z-50 h-[100dvh] w-screen'
          : split
            ? 'relative mx-auto aspect-[20/13] max-h-[88dvh] min-h-[420px] w-full rounded-lg'
            : [
                'relative mx-auto w-full max-w-[680px] sm:rounded-lg',
                wide ? 'h-[75dvh] max-h-[860px] min-h-[420px]' : 'grid grid-cols-1'
              ]
      ]"
      tabindex="0"
      role="region"
      :aria-label="t('冠動脈の 3D と透視')"
      data-testid="cath-review-viewer"
      @keydown="input.onKey"
    >
      <div
        ref="drag"
        class="cursor-grab select-none [container-type:size] active:cursor-grabbing"
        :class="[
          wide || fullscreen.active.value
            ? 'absolute inset-0'
            : 'relative row-start-2 aspect-square max-h-[calc(100svh-4rem)] w-full',
          fullscreen.active.value ? 'touch-none' : 'touch-pan-x touch-pan-y'
        ]"
        data-testid="cath-review-drag"
        @pointerdown="gestures.down"
        @pointermove="gestures.move"
        @pointerup="gestures.up"
        @pointercancel="gestures.up"
        @wheel="gestures.wheel"
      >
        <!-- 透視も 3D も正方形に描く(1 つなら中央、並べて表示では左に 3D・右に透視。操作はそのすぐ上と下。ReviewOverlay) -->
        <div class="absolute inset-0 flex items-center justify-center">
          <div
            v-if="mode !== 'xray'"
            ref="square3d"
            class="relative aspect-square shrink-0"
            :style="paneStyle"
            data-testid="cath-review-square"
          >
            <CoronaryView
              ref="model3d"
              :selected="selectedLesion"
              :focus="focus"
              class="absolute inset-0"
              :doc="doc"
              :angles="shown"
              :zoom="zoom"
              :numbers="toggles.numbers"
              :main-only="toggles.mainOnly"
            />
            <PatientDirections
              v-if="!hidden"
              :angles="shown"
              class="top-[22%] right-1 w-[18%] max-w-20"
            />
          </div>
          <div
            v-show="mode !== '3d'"
            class="relative aspect-square shrink-0"
            :style="paneStyle"
            data-testid="cath-review-xray-pane"
          >
            <canvas
              ref="canvas"
              width="512"
              height="512"
              class="absolute inset-0 block h-full w-full object-contain"
              role="img"
              :aria-label="t('冠動脈造影の透視。ドラッグか矢印キーで C アームの角度を変えます')"
            />
            <p
              v-if="state !== 'ready'"
              class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80"
            >
              {{
                state === 'loading'
                  ? t('準備しています…')
                  : state === 'unsupported'
                    ? t('この端末では造影をその場で描けません。')
                    : state === 'lost'
                      ? t('表示が止まりました。戻らないときはページを読み込み直してください。')
                      : t('造影を始められませんでした。')
              }}
            </p>
          </div>
        </div>
      </div>
      <ReviewOverlay
        v-model:approach="scene.approach.value"
        v-model:focus="focus"
        v-model:paused="scene.paused.value"
        :ready="state === 'ready'"
        :segments="doc.lesions.map(l => l.segment)"
        :selected="selectedLesion"
        :mode="mode"
        @lesion="_rankViews"
        :angles="shown"
        :vessel="vessel"
        :views="views"
        :zoom="zoom"
        :toggles="toggles"
        :full="fullscreen.active.value"
        :wide="wide"
        :hidden="hidden"
        @mode="next => (selectedMode = next)"
        @step="scene.stepFrame"
        @vessel="next => scene.setVessel(next)"
        @zoom="step"
        @toggle="key => (toggles[key] = !toggles[key])"
        @fullscreen="toggleFullscreen"
        @hide="hidden = !hidden"
        @go-to="goTo"
        @pad="input.padMove"
        @angles="next => Object.assign(angles, next)"
      />
    </div>
    <p class="text-center text-xs text-slate-500 max-sm:px-3">
      {{ t('血管か凡例を押すと、その冠動脈を強調します。「全体」で元に戻ります。') }}
      {{
        t(
          'ピンチかホイールで近づけます。角度はジョイパッドやボタン、PC のドラッグ・矢印キー・スライダーでも変えられます。'
        )
      }}
      {{ t('3D は透視と同じ向き(検出器の側から見た向き)です。') }}
      <template v-if="split">{{ t('左が冠動脈の 3D、右が透視です。') }}</template>
    </p>
  </section>
</template>
