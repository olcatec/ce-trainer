<script setup lang="ts">
/**
 * 結果の画面の見直し: 冠動脈を強調した 3D と、透視(造影)を切り替えて見る。角度は両方で同じ(3D は透視と同じ向き)。
 * 角度: PC は画像のドラッグか、画像を選んで矢印キー、スマホはジョイパッド。病変がよく見える角度へ 1 回で移れる。
 * 透視は見えている間だけ描く(画面の外や 3D のときは止める)
 */
import { mdiMagnifyMinusOutline, mdiMagnifyPlusOutline } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import { roundAngles, STANDARD_VIEWS } from '@/sim/cath/quiz/angleControl'
import type { CathCaseDoc, CathView } from '@/sim/cath/quiz/caseDoc'
import { ZOOM_RANGE } from '@/sim/cath/review/coronaryModel3d'
import { CORONARY_COLORS } from '@/sim/cath/review/vesselTubes'
import { angleLabel, type CarmAngles } from '@/sim/cath/xray/carmCamera'
import CoronaryView from './CoronaryView.vue'
import AngleSliders from './AngleSliders.vue'
import JoyPad from './JoyPad.vue'
import { useAngleInput } from './useAngleInput'
import { useCathScene } from './useCathScene'

const props = defineProps<{ doc: CathCaseDoc }>()
const t = useT()

const mode = ref<'3d' | 'xray'>('3d')
const visible = ref(true)
const canvas = ref<HTMLCanvasElement | null>(null)
const viewer = ref<HTMLElement | null>(null)
const scene = useCathScene(
  canvas,
  props.doc,
  computed(() => mode.value === 'xray' && visible.value),
  props.doc.debrief.views[0] ?? props.doc.start
)
const { angles, vessel, state } = scene
const shown = computed(() => roundAngles(angles))
const input = useAngleInput(angles, () => true)
const zoom = ref(1)
const heart = ref(true)
const numbers = ref(true)

const _wideQuery = window.matchMedia('(min-width: 1024px)')
const wide = ref(_wideQuery.matches)
const _onWide = () => (wide.value = _wideQuery.matches)
let _observer: IntersectionObserver | null = null

const MODES: { value: '3d' | 'xray'; label: MessageKey }[] = [
  { value: '3d', label: '3D(冠動脈を強調)' },
  { value: 'xray', label: '透視(造影)' }
]
const VESSELS: { value: VesselName; label: MessageKey }[] = [
  { value: 'lca', label: 'LCA(左冠動脈)' },
  { value: 'rca', label: 'RCA(右冠動脈)' }
]
const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`
const LEGEND: { color: string; label: MessageKey }[] = [
  { color: hex(CORONARY_COLORS.lad), label: '左主幹部・左前下行枝' },
  { color: hex(CORONARY_COLORS.lcx), label: '左回旋枝' },
  { color: hex(CORONARY_COLORS.rca), label: '右冠動脈' },
  { color: '#fde047', label: '責任病変' }
]

function goTo(view: CarmAngles & { vessel?: VesselName }): void {
  Object.assign(angles, { lao: view.lao, cranial: view.cranial })
  if (view.vessel) scene.setVessel(view.vessel)
}
const isAt = (view: CarmAngles) =>
  shown.value.lao === view.lao && shown.value.cranial === view.cranial
const step = (delta: number) =>
  (zoom.value = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], zoom.value + delta)))

onMounted(() => {
  _wideQuery.addEventListener('change', _onWide)
  _observer = new IntersectionObserver(([entry]) => (visible.value = !!entry?.isIntersecting))
  if (viewer.value) _observer.observe(viewer.value)
})
onBeforeUnmount(() => {
  _wideQuery.removeEventListener('change', _onWide)
  _observer?.disconnect()
})

const CHIP = 'rounded-lg border px-2.5 py-1.5 text-xs font-medium transition'
const chip = (on: boolean) => [
  CHIP,
  on
    ? 'border-teal-600 bg-teal-50 text-teal-900'
    : 'border-slate-300 text-slate-700 hover:border-teal-500'
]
const toView = (view: CathView) => `${view.vessel === 'lca' ? 'LCA' : 'RCA'} ${angleLabel(view)}`
</script>

<template>
  <section class="mt-5 space-y-3" data-testid="cath-review">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-bold text-slate-700">{{ t('冠動脈の 3D と透視') }}</h3>
      <div class="flex gap-2" role="tablist">
        <button
          v-for="item in MODES"
          :key="item.value"
          type="button"
          role="tab"
          :aria-selected="mode === item.value"
          :class="[
            'rounded-xl border px-4 py-1.5 text-sm',
            mode === item.value
              ? 'border-teal-600 bg-teal-50 font-bold text-teal-900'
              : 'border-slate-300 text-slate-700 hover:border-teal-500'
          ]"
          :data-testid="`cath-review-${item.value}`"
          @click="mode = item.value"
        >
          {{ t(item.label) }}
        </button>
      </div>
    </div>
    <div
      ref="viewer"
      class="relative mx-auto aspect-square w-full max-w-[512px] overflow-hidden rounded-lg bg-black outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
      :class="wide ? 'cursor-grab active:cursor-grabbing' : ''"
      tabindex="0"
      data-testid="cath-review-viewer"
      @keydown="input.onKey"
      @pointerdown="input.dragStart"
      @pointermove="input.dragMove"
      @pointerup="input.dragEnd"
      @pointercancel="input.dragEnd"
    >
      <canvas
        v-show="mode === 'xray'"
        ref="canvas"
        width="512"
        height="512"
        class="absolute inset-0 block h-full w-full"
        role="img"
        :aria-label="t('冠動脈造影の透視。ドラッグか矢印キーで C アームの角度を変えます')"
      />
      <CoronaryView
        v-if="mode === '3d'"
        class="absolute inset-0"
        :doc="doc"
        :angles="shown"
        :zoom="zoom"
        :heart="heart"
        :numbers="numbers"
      />
      <span
        class="font-num pointer-events-none absolute top-2 left-2 z-20 text-sm font-bold text-white/90"
        data-testid="cath-review-angle"
        >{{ angleLabel(shown) }}</span
      >
      <span
        v-if="mode === 'xray'"
        class="font-num pointer-events-none absolute top-2 right-2 text-sm font-bold text-white/90"
        >{{ vessel === 'lca' ? 'LCA' : 'RCA' }}</span
      >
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
    <p class="hidden text-center text-xs text-slate-500 lg:block">
      {{ t('画像のドラッグ・画像を選んで矢印キー・下のスライダーで角度を変えます。') }}
      {{ t('3D は透視と同じ向き(検出器の側から見た向き)です。') }}
    </p>

    <ul v-if="mode === '3d'" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
      <li v-for="item in LEGEND" :key="item.label" class="inline-flex items-center gap-1.5">
        <span class="inline-block h-2.5 w-2.5 rounded-full" :style="{ background: item.color }" />
        {{ t(item.label) }}
      </li>
    </ul>
    <div v-if="mode === '3d'" class="flex flex-wrap items-center gap-2">
      <button type="button" :class="chip(heart)" :aria-pressed="heart" @click="heart = !heart">
        {{ t('心臓と大動脈') }}
      </button>
      <button
        type="button"
        :class="chip(numbers)"
        :aria-pressed="numbers"
        data-testid="cath-review-numbers"
        @click="numbers = !numbers"
      >
        {{ t('区域の番号') }}
      </button>
      <span class="ml-auto inline-flex gap-1">
        <button
          type="button"
          :class="chip(false)"
          :disabled="zoom <= ZOOM_RANGE[0]"
          :aria-label="t('離す')"
          @click="step(-1)"
        >
          <SvgIcon :path="mdiMagnifyMinusOutline" :size="18" />
        </button>
        <button
          type="button"
          :class="chip(false)"
          :disabled="zoom >= ZOOM_RANGE[1]"
          :aria-label="t('責任病変に近づける')"
          data-testid="cath-review-zoom-in"
          @click="step(1)"
        >
          <SvgIcon :path="mdiMagnifyPlusOutline" :size="18" />
        </button>
      </span>
    </div>
    <div v-else role="radiogroup" :aria-label="t('造影する冠動脈')" class="grid grid-cols-2 gap-2">
      <button
        v-for="item in VESSELS"
        :key="item.value"
        type="button"
        role="radio"
        :aria-checked="vessel === item.value"
        :class="[
          'rounded-xl border px-3 py-2 text-sm font-bold',
          vessel === item.value
            ? 'border-teal-600 bg-teal-50 text-teal-900'
            : 'border-slate-300 text-slate-700 hover:border-teal-500'
        ]"
        @click="scene.setVessel(item.value)"
      >
        {{ t(item.label) }}
      </button>
    </div>

    <div>
      <p class="text-xs text-slate-500">{{ t('病変がよく見える角度') }}</p>
      <ul class="mt-1 space-y-1.5">
        <li v-for="(view, index) in doc.debrief.views" :key="index" class="text-sm">
          <button
            type="button"
            :class="chip(isAt(view) && (mode === '3d' || vessel === view.vessel))"
            data-testid="cath-review-view"
            @click="goTo(view)"
          >
            <span class="font-num">{{ toView(view) }}</span>
          </button>
          <span v-if="view.note" class="ml-2 text-slate-600">{{ view.note }}</span>
        </li>
      </ul>
    </div>
    <AngleSliders v-if="wide" :angles="shown" @change="next => Object.assign(angles, next)" />
    <div class="flex items-start gap-4">
      <JoyPad v-if="!wide" @move="input.padMove" />
      <div
        class="grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-4"
        role="group"
        :aria-label="t('よく使う角度')"
      >
        <button
          v-for="view in STANDARD_VIEWS"
          :key="view.label"
          type="button"
          :class="chip(isAt(view.angles))"
          @click="goTo(view.angles)"
        >
          <span class="font-num">{{ view.label }}</span>
        </button>
      </div>
    </div>
  </section>
</template>
