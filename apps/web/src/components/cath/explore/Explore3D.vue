<script setup lang="ts">
/**
 * 「バーチャル冠動脈」の冠動脈の 3D。造影のレンダラーを借りて描く(WebGL のコンテキストを 1 つに保つ。0.8.1 の教訓)。
 * 走行・病変を変えたら作り直し、角度・倍率・表示を変えたら描き直す。押した位置の血管は pick で親が問う
 */
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { WebGLRenderer } from 'three'
import type { VesselFocus } from '@/sim/cath/review/vesselFocus'
import { useT } from '@/i18n'
import type { CoronaryTree } from '@/sim/cath/coronaryCore'
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import {
  CoronaryModel3D,
  type ScreenLabel,
  type VesselPick
} from '@/sim/cath/review/coronaryModel3d'
import type { LesionMarking } from '@/sim/cath/review/reviewMeshes'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

const props = defineProps<{
  doc: CathCaseDoc
  marking: LesionMarking
  angles: CarmAngles
  zoom: number
  numbers: boolean
  mainOnly: boolean
  focus: VesselFocus
  /** 借りる造影のレンダラー(まだ無い・失ったときは null) */
  renderer: WebGLRenderer | null
  /** マウスを乗せている血管(仮の文字を出す) */
  hover: VesselPick | null
  /** 造影を描けない端末(借りるレンダラーが来ない。「準備しています…」のままにしない) */
  unavailable?: boolean
  /** 描かない(スマホで C アームに切り替えて隠している間。戻したら描き直す) */
  paused?: boolean
}>()
const emit = defineEmits<{ built: [tree: CoronaryTree] }>()
const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const state = ref<'loading' | 'ready' | 'failed'>('loading')
const labels = shallowRef<ScreenLabel[]>([])
let _model: CoronaryModel3D | null = null
let _frame = 0
let _observer: ResizeObserver | null = null

function _draw(): void {
  if (_frame) return
  _frame = requestAnimationFrame(() => {
    _frame = 0
    const model = _model
    if (!model || props.paused) return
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
  // 隠している間(大きさ 0)は合わせない。見せたときに ResizeObserver がもう一度呼ぶ
  if (!element || !_model || !element.clientWidth || !element.clientHeight) return
  _model.resize(element.clientWidth, element.clientHeight)
  _draw()
}

function _dispose(): void {
  _observer?.disconnect()
  _observer = null
  _model?.dispose()
  _model = null
}

/** 造影のレンダラーができたら作る。失ったら捨て、戻ったら作り直す */
watch(
  () => [canvas.value, props.renderer] as const,
  ([element, renderer]) => {
    _dispose()
    if (!element || !renderer) {
      state.value = 'loading'
      return
    }
    try {
      _model = new CoronaryModel3D(element, props.doc, {
        shared: renderer,
        marking: props.marking
      })
    } catch {
      state.value = 'failed'
      return
    }
    state.value = 'ready'
    emit('built', _model.tree)
    _observer = new ResizeObserver(_fit)
    _observer.observe(element)
    _fit()
  },
  { flush: 'post' }
)

watch(
  () => [props.doc, props.marking] as const,
  ([doc, marking], [previousDoc]) => {
    if (!_model) return
    if (doc === previousDoc) {
      // 選んだ病変だけが変わった: 印だけを替える
      _model.setMarking(marking)
    } else {
      _model.setDoc(doc, marking)
      emit('built', _model.tree)
    }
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
    props.mainOnly,
    props.paused
  ],
  () => _draw()
)

/** キャンバスの左上からの位置(CSS の画素)の血管 */
function pick(x: number, y: number): VesselPick | null {
  return _model?.pick(x, y) ?? null
}

function pickGroup(x: number, y: number): VesselFocus {
  return _model?.pickGroup(x, y) ?? null
}

defineExpose({ pick, pickGroup })

onBeforeUnmount(() => {
  cancelAnimationFrame(_frame)
  _dispose()
})
</script>

<template>
  <div class="relative h-full w-full overflow-hidden" data-testid="cath-explore-3d">
    <canvas
      ref="canvas"
      class="block h-full w-full"
      role="img"
      :aria-label="
        t('冠動脈の 3D。透視と同じ向きで、角度に合わせて回ります。置いた病変を押すと選べます')
      "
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
      :data-testid="label.lesion ? 'cath-explore-3d-lesion' : undefined"
      >{{ label.text }}</span
    >
    <span
      v-if="hover"
      class="font-num pointer-events-none absolute z-20 -translate-x-1/2 translate-y-2 rounded bg-teal-500 px-1.5 text-xs font-bold whitespace-nowrap text-white shadow"
      :style="{ left: `${hover.x}px`, top: `${hover.y}px` }"
      data-testid="cath-explore-hover"
      >#{{ hover.segment }}</span
    >
    <p
      v-if="state !== 'ready'"
      class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80"
    >
      {{
        state === 'loading' && !unavailable
          ? t('準備しています…')
          : t('この端末では 3D を表示できません。')
      }}
    </p>
  </div>
</template>
