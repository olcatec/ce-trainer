<script setup lang="ts">
/**
 * 結果の画面の、冠動脈を強調した 3D。角度・近づける倍率・表示の切り替えを変えたときだけ描き、文字(区域の番号・責任病変)を重ねる
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { VesselFocus } from '@/sim/cath/review/vesselFocus'
import { useT } from '@/i18n'
import { loadCathCore } from '@/sim/cath/core'
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { CoronaryModel3D, type ScreenLabel } from '@/sim/cath/review/coronaryModel3d'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

const props = defineProps<{
  doc: CathCaseDoc
  selected: number
  angles: CarmAngles
  zoom: number
  numbers: boolean
  mainOnly: boolean
  focus: VesselFocus
}>()
const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const state = ref<'loading' | 'ready' | 'failed'>('loading')
const labels = ref<ScreenLabel[]>([])
let _model: CoronaryModel3D | null = null
let _frame = 0
let _observer: ResizeObserver | null = null
let _disposed = false

function _draw(): void {
  if (_frame) return
  _frame = requestAnimationFrame(() => {
    _frame = 0
    const model = _model
    if (!model) return
    model.setAngles(props.angles)
    model.setZoom(props.zoom)
    model.setFocus(props.focus)
    model.setMainOnly(props.mainOnly)
    model.render()
    labels.value = model.labels(props.numbers)
  })
}

function _fit(): void {
  const element = canvas.value
  if (!element || !_model) return
  _model.resize(element.clientWidth, element.clientHeight)
  _draw()
}

onMounted(async () => {
  try {
    await loadCathCore()
    if (_disposed || !canvas.value) return
    _model = new CoronaryModel3D(canvas.value, props.doc, {
      marking: { list: props.doc.lesions, selected: props.selected }
    })
  } catch {
    state.value = 'failed'
    return
  }
  state.value = 'ready'
  _observer = new ResizeObserver(_fit)
  _observer.observe(canvas.value)
  _fit()
})

watch(
  () => props.selected,
  selected => {
    _model?.setMarking({ list: props.doc.lesions, selected })
    _draw()
  }
)

watch(
  () => [
    props.angles.lao,
    props.angles.cranial,
    props.zoom,
    props.focus,
    props.numbers,
    props.mainOnly
  ],
  () => _draw()
)

function pickGroup(x: number, y: number): VesselFocus {
  return _model?.pickGroup(x, y) ?? null
}

defineExpose({ pickGroup })

onBeforeUnmount(() => {
  _disposed = true
  cancelAnimationFrame(_frame)
  _observer?.disconnect()
  _model?.dispose()
  _model = null
})
</script>

<template>
  <div class="relative h-full w-full overflow-hidden" data-testid="cath-coronary-3d">
    <canvas
      ref="canvas"
      class="block h-full w-full"
      role="img"
      :aria-label="t('冠動脈を強調した 3D。透視と同じ向きで、角度に合わせて回ります')"
    />
    <span
      v-for="label in labels"
      :key="label.text"
      :class="[
        'font-num pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded px-1 text-xs font-bold whitespace-nowrap',
        label.lesion
          ? label.selected
            ? 'z-10 -mt-0.5 bg-yellow-300 text-slate-900 shadow'
            : 'z-10 -mt-0.5 bg-slate-200 text-slate-900 shadow'
          : '-mt-1 bg-slate-900/70 text-white/90'
      ]"
      :style="{ left: `${label.x}px`, top: `${label.y}px` }"
      :data-testid="label.lesion ? 'cath-3d-lesion' : undefined"
      >{{ label.text }}</span
    >
    <p
      v-if="state !== 'ready'"
      class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80"
    >
      {{ state === 'loading' ? t('準備しています…') : t('この端末では 3D を表示できません。') }}
    </p>
  </div>
</template>
