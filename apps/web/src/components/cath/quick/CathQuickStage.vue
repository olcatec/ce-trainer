<script setup lang="ts">
/**
 * 心カテクイック判定の画面(2026-12-17 オーナー決定): 出題したらすぐ、責任病変がよく見える 2 方向の造影を並べる。
 * 押した方の画面がアクティブで、ドラッグ・矢印キー・ジョイパッド・スライダー・よく使う角度はアクティブな方を動かす。
 * 左右の冠動脈を切り替えると、その側の 2 方向へ。「ベストビューに戻す」で始めの 2 方向へ。
 * PC は 2 つを左右に並べ、右の列に患者と C アームの 3D(アクティブな方の角度)と操作。
 * スマホは透視の右に角度のボタン・ベストビューに戻す・ジョイパッドを上から順に並べる。
 * WebGL のコンテキストは 1 つ(2 方向目は造影のレンダラーで描いて 2D のキャンバスに写す。useCathScene の second)
 */
import { mdiClipboardTextOutline, mdiStarOutline } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, reactive, ref, toRef } from 'vue'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CathApproach from '@/components/cath/CathApproach.vue'
import AngleSliders from '@/components/cath/play/AngleSliders.vue'
import CarmView from '@/components/cath/play/CarmView.vue'
import JoyPad from '@/components/cath/play/JoyPad.vue'
import { useAngleInput } from '@/components/cath/play/useAngleInput'
import { useCathScene } from '@/components/cath/play/useCathScene'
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

const VESSELS: { value: VesselName; label: 'LCA(左冠動脈)' | 'RCA(右冠動脈)' }[] = [
  { value: 'lca', label: 'LCA(左冠動脈)' },
  { value: 'rca', label: 'RCA(右冠動脈)' }
]
</script>

<template>
  <!-- スマホでは透視 2 枚の横に操作を 3 段で配置。横向きで幅があれば透視も左右に並べる。 -->
  <div
    class="mx-auto grid gap-x-3 gap-y-2.5 lg:gap-4"
    :class="
      wide
        ? 'max-w-[max(78rem,calc(200dvh-4rem))] grid-cols-[minmax(0,1fr)_clamp(20rem,21%,28rem)]'
        : 'max-w-[max(20rem,calc(50dvh+1rem))] grid-cols-[minmax(0,1fr)_7rem] grid-rows-[auto_1fr_auto_auto_auto] sm:landscape:max-w-none sm:landscape:grid-cols-[minmax(0,1fr)_14.5rem]'
    "
    data-testid="cath-quick-stage"
  >
    <div class="contents lg:block lg:space-y-2">
      <div class="contents lg:flex lg:flex-wrap lg:items-center lg:gap-2">
        <div class="col-span-full flex flex-wrap items-center gap-1.5 lg:contents">
          <DifficultyBadge v-if="difficulty" :difficulty="difficulty" />
          <div role="radiogroup" :aria-label="t('造影する冠動脈')" class="flex gap-1.5">
            <button
              v-for="item in VESSELS"
              :key="item.value"
              type="button"
              role="radio"
              :aria-checked="vessel === item.value"
              :class="[
                'rounded-lg border px-2.5 py-1 text-xs font-bold',
                vessel === item.value
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-slate-300 text-slate-700 hover:border-teal-500'
              ]"
              :data-testid="`cath-quick-vessel-${item.value}`"
              @click="setVessel(item.value)"
            >
              {{ item.value === 'lca' ? 'LCA' : 'RCA' }}
            </button>
          </div>
          <CathApproach v-model="scene.approach.value" />
        </div>
        <button
          type="button"
          :disabled="atBest"
          class="col-start-2 row-start-3 inline-flex items-center justify-center gap-1 rounded-lg border border-amber-400 py-2 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-40 lg:px-2.5 lg:py-1"
          data-testid="cath-quick-best"
          @click="backToBest"
        >
          <SvgIcon class="hidden sm:landscape:block lg:block" :path="mdiStarOutline" :size="14" />
          {{ t('ベストビューに戻す') }}
        </button>
      </div>
      <div
        class="col-start-1 row-span-3 row-start-2 grid min-w-0 content-center gap-2 sm:landscape:grid-cols-2 lg:grid-cols-2"
      >
        <div
          v-for="pane in [0, 1] as const"
          :key="pane"
          :class="[
            'relative aspect-square w-full overflow-hidden rounded-lg bg-black ring-offset-2 transition',
            current === pane ? 'ring-3 ring-teal-400' : 'ring-1 ring-slate-300'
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
            class="font-num pointer-events-none absolute top-2 left-2 text-sm font-bold text-white/90"
            :data-testid="`cath-quick-angle-${pane}`"
            >{{ angleLabel(shown[pane].value) }}</span
          >
          <span
            class="font-num pointer-events-none absolute top-2 right-2 text-sm font-bold text-white/90"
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
      <p v-if="wide" class="text-center text-xs text-slate-500">
        {{
          t(
            '押した方の画面を、ドラッグ・矢印キー(Shift で 5° ずつ)・右のスライダーと角度のボタンで動かします。'
          )
        }}
      </p>
    </div>

    <aside class="contents lg:block lg:space-y-4">
      <CarmView
        v-if="wide"
        :angles="currentShown"
        :renderer="renderer"
        :standalone="state === 'unsupported' || state === 'failed'"
        data-testid="cath-room-view"
      />
      <AngleSliders
        v-if="wide"
        :angles="currentShown"
        @change="next => Object.assign(currentAngles, next)"
      />
      <!-- 左右を切り替えても戻すボタンとパッドが動かないよう、7 方向分の最小高を確保する。 -->
      <div
        class="col-start-2 row-start-2 grid gap-1 sm:landscape:grid-cols-2 lg:grid-cols-2 lg:gap-1.5"
        :class="
          !wide && [
            'h-full min-h-[13.75rem] auto-rows-fr self-end sm:landscape:min-h-[7.75rem]',
            vessel === 'lca' ? 'max-h-96 sm:landscape:max-h-56' : 'max-h-56 sm:landscape:max-h-32'
          ]
        "
        :aria-label="t('よく使う角度')"
        role="group"
      >
        <button
          v-for="view in STANDARD_VIEWS[vessel]"
          :key="view.label"
          type="button"
          :title="t(view.shows)"
          class="rounded-lg border border-slate-300 text-xs font-medium whitespace-nowrap text-slate-700 transition hover:border-teal-500 aria-pressed:border-teal-600 aria-pressed:bg-teal-50 aria-pressed:text-teal-900 lg:px-2.5 lg:py-1.5"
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
        @move="inputs[current].padMove"
      />
      <button
        type="button"
        class="col-span-full flex w-full items-center justify-center gap-1 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-800"
        data-testid="cath-to-findings"
        @click="emit('finish')"
      >
        <SvgIcon :path="mdiClipboardTextOutline" :size="18" />
        {{ t('所見入力に進む') }}
      </button>
    </aside>
  </div>
</template>
