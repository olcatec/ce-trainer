<script setup lang="ts">
/**
 * 結果の画面の見直し: 冠動脈を強調した 3D と、透視(造影)を切り替えて見る。角度は両方で同じ(3D は透視と同じ向き)。
 * 操作(切り替え・表示・ジョイパッド・角度のボタン・PC のスライダー)は、全部画像の上に重ねる(ReviewOverlay)。
 * 全画面にできる。角度: 画像のドラッグ(1 本指・マウス)・画像を選んで矢印キー・ジョイパッド・スライダー。
 * 3D はピンチと PC のホイールで近づける・離す
 * 透視は見えている間だけ描く(画面の外や 3D のときは止める。初めて透視にしたときに作る)
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useT } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import { roundAngles } from '@/sim/cath/quiz/angleControl'
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { ZOOM_RANGE } from '@/sim/cath/review/coronaryModel3d'
import type { CarmAngles } from '@/sim/cath/xray/carmCamera'
import CoronaryView from './CoronaryView.vue'
import ReviewOverlay, { type ReviewMode, type ReviewToggle } from './ReviewOverlay.vue'
import { useAngleInput } from './useAngleInput'
import { useCathScene } from './useCathScene'
import { useViewerFullscreen } from './useViewerFullscreen'
import { useViewerGestures } from './useViewerGestures'

const props = defineProps<{ doc: CathCaseDoc }>()
const t = useT()

const mode = ref<ReviewMode>('3d')
const visible = ref(true)
const canvas = ref<HTMLCanvasElement | null>(null)
const viewer = ref<HTMLElement | null>(null)
const fullscreen = useViewerFullscreen()
const scene = useCathScene(
  canvas,
  props.doc,
  computed(() => mode.value === 'xray' && (visible.value || fullscreen.active.value)),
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
const gestures = useViewerGestures(angles, () => (mode.value === '3d' ? _zoomControl : null))
const toggles = reactive<Record<ReviewToggle, boolean>>({
  mainOnly: false,
  numbers: true,
  heart: true
})
const hidden = ref(false)

const _wideQuery = window.matchMedia('(min-width: 1024px)')
const wide = ref(_wideQuery.matches)
const _onWide = () => (wide.value = _wideQuery.matches)
let _observer: IntersectionObserver | null = null

function goTo(view: CarmAngles & { vessel?: VesselName }): void {
  Object.assign(angles, { lao: view.lao, cranial: view.cranial })
  if (view.vessel) scene.setVessel(view.vessel)
}
/** ボタンは 1.5 倍ずつ */
const step = (delta: number) => _zoomControl.set(zoom.value * 1.5 ** delta)

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape' && fullscreen.active.value) {
    event.preventDefault()
    void fullscreen.exit()
    return
  }
  input.onKey(event)
}

function toggleFullscreen(): void {
  fullscreen.toggle()
  // 全画面でも矢印キーが効くよう、画像に入力を向ける
  viewer.value?.focus({ preventScroll: true })
}

onMounted(() => {
  _wideQuery.addEventListener('change', _onWide)
  _observer = new IntersectionObserver(([entry]) => (visible.value = !!entry?.isIntersecting))
  if (viewer.value) _observer.observe(viewer.value)
})
onBeforeUnmount(() => {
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
          : 'relative mx-auto h-[75dvh] max-h-[860px] min-h-[420px] w-full max-w-[680px] sm:rounded-lg'
      ]"
      tabindex="0"
      role="region"
      :aria-label="t('冠動脈の 3D と透視')"
      data-testid="cath-review-viewer"
      @keydown="onKey"
    >
      <div
        class="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
        data-testid="cath-review-drag"
        @pointerdown="gestures.down"
        @pointermove="gestures.move"
        @pointerup="gestures.up"
        @pointercancel="gestures.up"
        @wheel="gestures.wheel"
      >
        <canvas
          v-show="mode === 'xray'"
          ref="canvas"
          width="512"
          height="512"
          class="absolute inset-0 block h-full w-full object-contain"
          role="img"
          :aria-label="t('冠動脈造影の透視。ドラッグか矢印キーで C アームの角度を変えます')"
        />
        <CoronaryView
          v-if="mode === '3d'"
          class="absolute inset-0"
          :doc="doc"
          :angles="shown"
          :zoom="zoom"
          :heart="toggles.heart"
          :numbers="toggles.numbers"
          :main-only="toggles.mainOnly"
        />
        <p
          v-if="mode === 'xray' && state !== 'ready'"
          class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80"
        >
          {{
            state === 'loading'
              ? t('準備しています…')
              : state === 'unsupported'
                ? t('この端末では造影をその場で描けません。')
                : t('造影を始められませんでした。')
          }}
        </p>
      </div>
      <ReviewOverlay
        :mode="mode"
        :angles="shown"
        :vessel="vessel"
        :views="doc.debrief.views"
        :zoom="zoom"
        :toggles="toggles"
        :full="fullscreen.active.value"
        :wide="wide"
        :hidden="hidden"
        @mode="next => (mode = next)"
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
      {{
        t(
          '1 本指かマウスのドラッグで回し、ピンチかホイールで近づけます。ジョイパッド・角度のボタン・PC の矢印キーとスライダーも使えます。'
        )
      }}
      {{ t('3D は透視と同じ向き(検出器の側から見た向き)です。') }}
    </p>
  </section>
</template>
