<script setup lang="ts">
/**
 * 心カテクイック判定の画面(2026-12-17 オーナー決定): 出題したらすぐ、責任病変がよく見える 2 方向の造影を並べる。
 * 押した方の画面がアクティブで、ドラッグ・矢印キー・ジョイパッド・スライダー・よく使う角度はアクティブな方を動かす。
 * 左右の冠動脈を切り替えると、その側の 2 方向へ。「ベストビューに戻す」で始めの 2 方向へ。
 * PC は 2 つを左右に並べ、右の列に患者と C アームの 3D(アクティブな方の角度)と操作。
 * スマホは透視の右に角度のボタン・ベストビューに戻す・ジョイパッドを上から順に並べる。
 * WebGL のコンテキストは 1 つ(2 方向目は造影のレンダラーで描いて 2D のキャンバスに写す。useCathScene の second)
 */
import { mdiClipboardTextOutline } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, reactive, ref, toRef, watch } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import AngleSliders from '@/components/cath/play/AngleSliders.vue'
import CarmView from '@/components/cath/play/CarmView.vue'
import JoyPad from '@/components/cath/play/JoyPad.vue'
import { useAngleInput } from '@/components/cath/play/useAngleInput'
import { useCathScene } from '@/components/cath/play/useCathScene'
import { useViewerFullscreen } from '@/components/cath/play/useViewerFullscreen'
import QuickToolbar from '@/components/cath/quick/QuickToolbar.vue'
import type { Difficulty } from '@/gamification/difficulty'
import { useT } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import { roundAngles, STANDARD_VIEWS } from '@/sim/cath/quiz/angleControl'
import type { CathCaseDoc, CathView } from '@/sim/cath/quiz/caseDoc'
import { quickSide, quickPairs, VESSEL_PAIRS } from '@/sim/cath/quiz/caseViews'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'

const props = defineProps<{
  doc: CathCaseDoc
  active: boolean
  /** 症例の難易度(点の倍率。プレイ中も見せる) */
  difficulty?: Difficulty
}>()
const emit = defineEmits<{ finish: [] }>()
const t = useT()
const { active: full, toggle: toggleFullscreen, exit: exitFullscreen } = useViewerFullscreen()
const hidden = ref(false)

/** 2 方向目を何コマに 1 回描くか(重い端末で間引く) */
const SECOND_EVERY = 1

// 始めは病変の側の定番の 2 方向。よく見える角度が出たら、そちらへ移す(コアの読み込みの後すぐ)
const _side: VesselName = quickSide(props.doc)
const _fallback: [CathView, CathView] = [
  { vessel: _side, ...VESSEL_PAIRS[_side][0] },
  { vessel: _side, ...VESSEL_PAIRS[_side][1] }
]
let _pairs: Awaited<ReturnType<typeof quickPairs>> | null = null
const best = ref<[CathView, CathView]>(_fallback)

const canvas = ref<HTMLCanvasElement | null>(null)
const canvas2 = ref<HTMLCanvasElement | null>(null)
const angles2 = reactive<CarmAngles>({ lao: _fallback[1].lao, cranial: _fallback[1].cranial })
const scene = useCathScene(canvas, props.doc, toRef(props, 'active'), _fallback[0], {
  second: { canvas: canvas2, angles: angles2, every: SECOND_EVERY }
})
const { angles, vessel, state, renderer } = scene
const panes = [angles, angles2] as const
const shown = [computed(() => roundAngles(angles)), computed(() => roundAngles(angles2))] as const

/** アクティブな画面(0: 上・左、1: 下・右) */
const current = ref<0 | 1>(0)
const currentAngles = computed(() => panes[current.value])
const currentShown = computed(() => shown[current.value].value)

const inputs = [
  useAngleInput(angles, () => props.active && current.value === 0),
  useAngleInput(angles2, () => props.active && current.value === 1)
] as const

/** PC の幅(2 つを左右に、右の列に C アーム)か */
const _wideQuery = window.matchMedia('(min-width: 1024px)')
const wide = ref(_wideQuery.matches)
const _onWide = () => (wide.value = _wideQuery.matches)

/** 全画面でも透視のキャンバスは作り直さず、2 枚を置く領域に合わせて拡大する。 */
const stageLayout = computed(() => {
  if (hidden.value) return 'grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]'
  if (wide.value)
    return full.value
      ? 'grid-cols-[minmax(0,1fr)_clamp(18rem,23%,27rem)] grid-rows-[auto_minmax(0,1fr)]'
      : 'max-w-[max(78rem,calc(200dvh-4rem))] grid-cols-[minmax(0,1fr)_clamp(20rem,25%,31rem)]'
  return [
    'grid-cols-[minmax(0,1fr)_7rem] grid-rows-[auto_1fr_auto_auto_auto] min-[35rem]:landscape:grid-cols-[minmax(0,1fr)_14.5rem]',
    full.value
      ? 'min-[35rem]:landscape:grid-rows-[auto_1fr_auto_auto]'
      : 'max-w-[max(20rem,calc(50dvh+1rem))] min-[35rem]:landscape:max-w-none'
  ]
})

/** 画面のキャンバス(1 方向目は造影の WebGL、2 方向目は写す 2D) */
function setCanvas(pane: 0 | 1, element: unknown): void {
  const target = pane === 0 ? canvas : canvas2
  target.value = element instanceof HTMLCanvasElement ? element : null
}
function activate(pane: 0 | 1): void {
  if (pane === current.value) return
  // 前の画面のジョイパッドを止める(倒したまま切り替えると、戻ったときに勝手に動く)
  inputs[current.value].padMove(0, 0)
  current.value = pane
}
function onDown(pane: 0 | 1, event: PointerEvent): void {
  activate(pane)
  inputs[pane].dragStart(event)
}
function onKey(event: KeyboardEvent): void {
  inputs[current.value].onKey(event)
}

/** 2 方向をまとめて動かす */
function _setPair(pair: readonly [CarmAngles, CarmAngles]): void {
  Object.assign(angles, { lao: pair[0].lao, cranial: pair[0].cranial })
  Object.assign(angles2, { lao: pair[1].lao, cranial: pair[1].cranial })
}
/** 左右を切り替える: 2 方向ともその冠動脈の定番の角度へ */
function setVessel(next: VesselName): void {
  if (next === vessel.value) return
  scene.setVessel(next)
  _setPair(_pairs?.[next] ?? VESSEL_PAIRS[next])
}
/** 始めの 2 方向(よく見える角度)へ戻す */
function backToBest(): void {
  scene.setVessel(best.value[0].vessel)
  _setPair(best.value)
}
const atBest = computed(
  () =>
    vessel.value === best.value[0].vessel &&
    [0, 1].every(index => {
      const view = shown[index as 0 | 1].value
      return view.lao === best.value[index]!.lao && view.cranial === best.value[index]!.cranial
    })
)
function preset(view: CarmAngles): void {
  Object.assign(currentAngles.value, view)
}

// 所見入力へ進むときは v-show で画面が残るため、ここで全画面と背景のロックを解除する。
watch(
  () => props.active,
  active => {
    if (!active) void exitFullscreen()
  }
)
watch(full, active => {
  if (!active) hidden.value = false
})

let _disposed = false
onMounted(async () => {
  window.addEventListener('keydown', onKey)
  _wideQuery.addEventListener('change', _onWide)
  try {
    _pairs = await quickPairs(props.doc)
  } catch {
    // コアを読めなければ、始めの定番の 2 方向のまま(造影も描けないので、画面に理由が出る)
    return
  }
  if (_disposed) return
  best.value = _pairs[_side]
  // まだ動かしていなければ、よく見える角度へ
  const untouched =
    vessel.value === _side &&
    [0, 1].every(index => {
      const view = shown[index as 0 | 1].value
      return view.lao === _fallback[index]!.lao && view.cranial === _fallback[index]!.cranial
    })
  if (untouched) backToBest()
})
onBeforeUnmount(() => {
  _disposed = true
  window.removeEventListener('keydown', onKey)
  _wideQuery.removeEventListener('change', _onWide)
})

defineExpose({ summary: scene.summary })
</script>

<template>
  <div
    class="mx-auto grid gap-x-3 gap-y-2.5 lg:gap-4"
    :class="[
      stageLayout,
      full &&
        'fixed inset-0 z-50 h-dvh overflow-auto overscroll-contain bg-slate-950 p-2 lg:p-4 [@media(max-height:355px)]:gap-y-1'
    ]"
    data-testid="cath-quick-stage"
    :data-fullscreen="full"
  >
    <div :class="wide && !full ? 'space-y-2' : 'contents'">
      <QuickToolbar
        v-model="scene.approach.value"
        :difficulty="difficulty"
        :vessel="vessel"
        :at-best="atBest"
        :full="full"
        :hidden="hidden"
        @vessel="setVessel"
        @restore="backToBest"
        @fullscreen="toggleFullscreen"
        @hide="hidden = !hidden"
      />
      <div
        class="col-start-1 row-start-2 min-w-0 gap-2"
        :class="[
          !wide && !hidden && 'row-span-3',
          full
            ? 'flex min-h-0 items-center justify-center [container-type:size] portrait:flex-col'
            : 'grid content-center min-[35rem]:landscape:grid-cols-2 lg:grid-cols-2'
        ]"
      >
        <div
          v-for="pane in [0, 1] as const"
          :key="pane"
          :class="[
            'relative aspect-square overflow-hidden rounded-lg bg-black ring-offset-2 transition',
            full
              ? 'shrink-0 ring-offset-slate-950 portrait:w-[min(100cqw,calc((100cqh-0.5rem)/2))] landscape:w-[min(100cqh,calc((100cqw-0.5rem)/2))]'
              : 'w-full',
            current === pane ? 'ring-3 ring-sim-400' : 'ring-1 ring-slate-300'
          ]"
          :data-testid="`cath-quick-pane-${pane}`"
          :data-active="current === pane"
        >
          <!-- ref は関数で(v-for の中の文字列の ref は配列になる) -->
          <canvas
            :ref="element => setCanvas(pane, element)"
            width="512"
            height="512"
            class="block h-full w-full outline-none"
            :class="wide ? 'cursor-grab active:cursor-grabbing' : ''"
            tabindex="0"
            @focus="activate(pane)"
            :aria-label="
              pane === 0
                ? t('冠動脈造影の透視(1 方向目)。押すとこの画面の角度を変えられます')
                : t('冠動脈造影の透視(2 方向目)。押すとこの画面の角度を変えられます')
            "
            :data-testid="pane === 0 ? 'cath-canvas' : 'cath-quick-canvas-2'"
            @pointerdown="event => onDown(pane, event)"
            @pointermove="inputs[pane].dragMove"
            @pointerup="inputs[pane].dragEnd"
            @pointercancel="inputs[pane].dragEnd"
          />
          <span
            class="font-num pointer-events-none absolute top-2 left-2 text-sm font-bold text-white/90 max-sm:landscape:text-xs"
            :data-testid="`cath-quick-angle-${pane}`"
            >{{ angleLabel(shown[pane].value) }}</span
          >
          <span
            class="font-num pointer-events-none absolute top-2 right-2 text-sm font-bold text-white/90 max-sm:landscape:text-xs"
            >{{ vessel === 'lca' ? 'LCA' : 'RCA' }}</span
          >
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
      <p v-if="wide && !full" class="text-center text-xs text-slate-500">
        {{
          t(
            '押した方の画面を、ドラッグ・矢印キー(Shift で 5° ずつ)・右のスライダーと角度のボタンで動かします。'
          )
        }}
      </p>
    </div>

    <aside
      v-if="!hidden"
      class="contents lg:block lg:space-y-2 lg:[@media(min-height:800px)]:space-y-4"
      :class="full && 'lg:overflow-y-auto lg:px-1'"
    >
      <CarmView
        v-if="wide"
        :angles="currentShown"
        :renderer="renderer"
        :compact="full"
        :standalone="state === 'unsupported' || state === 'failed'"
        data-testid="cath-room-view"
      />
      <AngleSliders
        v-if="wide"
        :overlay="full"
        :angles="currentShown"
        @change="next => Object.assign(currentAngles, next)"
      />
      <!-- 左右を切り替えても戻すボタンとパッドが動かないよう、7 方向分の最小高を確保する。 -->
      <div
        class="col-start-2 row-start-2 grid gap-px overflow-hidden rounded-xl ring-1 min-[35rem]:landscape:grid-cols-2 lg:grid-cols-2"
        :class="[
          full ? 'bg-slate-700 ring-slate-700' : 'bg-slate-200 ring-slate-200',
          !wide && [
            'h-full min-h-[13.75rem] auto-rows-fr self-end min-[35rem]:landscape:min-h-[7.5rem]',
            vessel === 'lca'
              ? 'max-h-96 min-[35rem]:landscape:max-h-56'
              : 'max-h-56 min-[35rem]:landscape:max-h-32'
          ]
        ]"
        :aria-label="t('よく使う角度')"
        role="group"
      >
        <button
          v-for="view in STANDARD_VIEWS[vessel]"
          :key="view.label"
          type="button"
          :title="t(view.shows)"
          class="text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sim-500 lg:min-h-9 lg:px-2.5 lg:py-1.5"
          :class="
            full
              ? 'bg-slate-900 text-white hover:bg-slate-800 aria-pressed:bg-sim-700'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 aria-pressed:bg-sim-100 aria-pressed:font-bold aria-pressed:text-sim-900'
          "
          data-testid="cath-quick-preset"
          :aria-pressed="
            currentShown.lao === view.angles.lao && currentShown.cranial === view.angles.cranial
          "
          @click="preset(view.angles)"
        >
          <span class="font-num">{{ view.label }}</span>
        </button>
      </div>
      <JoyPad
        v-if="!wide"
        :key="current"
        class="col-start-2 row-start-4 justify-self-end"
        :size="112"
        :overlay="full"
        @move="inputs[current].padMove"
      />
      <button
        type="button"
        class="flex w-full items-center justify-center gap-1 rounded-xl bg-sim-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-sim-800 [@media(max-height:355px)]:py-1.5"
        :class="
          full && !wide
            ? 'col-span-full min-[35rem]:landscape:col-span-1 min-[35rem]:landscape:col-start-2 min-[35rem]:landscape:row-start-1'
            : 'col-span-full'
        "
        data-testid="cath-to-findings"
        @click="emit('finish')"
      >
        <SvgIcon :path="mdiClipboardTextOutline" :size="18" />
        {{ t('所見入力に進む') }}
      </button>
    </aside>
  </div>
</template>
