<script setup lang="ts">
/**
 * 心カテマスターの「冠動脈を作って学ぶ」(2026-12-16 オーナー決定)。
 * 造影(透視)と冠動脈の 3D を常に並べ(PC・横向きは左に 3D・右に造影、縦向きは上に造影・下に 3D)、同じ角度で回す。
 * 「病変を置く」のメニューで区域の番号を選ぶと、その区域の真ん中に病変を置き、一覧と編集で種類・狭窄度・位置などを変える
 * (最大 MAX_LESIONS。3D の上で置いた病変を押すと選ぶ。押して置くのは操作しにくいのでやめた: 2026-12-16 オーナー決定)。
 * 角度はよく使うので、PC は画像の右の縦の列、指の端末はジョイパッドの上の「角度」のメニューから選ぶ。
 * 走行は「走行を変える」で種から作り直し(優位の型は固定もできる)、病変は同じ区域・位置に残る。
 * 状態は URL の # の後ろに載せる(リンクで共有。サーバーには保存しない)。点数・記録は無い。
 * WebGL のコンテキストは造影の 1 つだけ(3D は借りて描く)
 * スマホ・タブレット(指で触る端末)は、開いたら全画面(重ねた層。最初の操作でブラウザの全画面にも入る)。
 * 指では 2 本指で回し(1 本指はページのスクロールと、押して病変を置く)、ジョイパッドも置く。全画面の間は、
 * 走行・角度・病変の操作を下から引き出すパネル(横向きは右の列)に移す(2026-12-16 オーナー指示)
 */
import {
  mdiAngleAcute,
  mdiArrowULeftTop,
  mdiCheck,
  mdiChevronDown,
  mdiChevronUp,
  mdiFullscreen,
  mdiFullscreenExit,
  mdiHeartOutline,
  mdiLinkVariant,
  mdiMagnifyMinusOutline,
  mdiMagnifyPlusOutline,
  mdiMapMarkerPlusOutline,
  mdiPound,
  mdiShuffleVariant,
  mdiSourceBranch
} from '@mdi/js'
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
  type ComponentPublicInstance
} from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import AngleSliders from '@/components/cath/play/AngleSliders.vue'
import JoyPad from '@/components/cath/play/JoyPad.vue'
import { useAngleInput } from '@/components/cath/play/useAngleInput'
import { useCathScene } from '@/components/cath/play/useCathScene'
import { useViewerFullscreen } from '@/components/cath/play/useViewerFullscreen'
import { useViewerGestures } from '@/components/cath/play/useViewerGestures'
import { useT, type MessageKey } from '@/i18n'
import { AortaModel, type VesselName } from '@/sim/cath/aortaCore'
import { SEGMENT_LABELS, type CoronaryTree, type Dominance } from '@/sim/cath/coronaryCore'
import { loadCathCore } from '@/sim/cath/core'
import { posedAorta } from '@/sim/cath/heartPose'
import type { LesionSpec } from '@/sim/cath/lesionSpec'
import { roundAngles } from '@/sim/cath/quiz/angleControl'
import { bestViews, type RankedView } from '@/sim/cath/quiz/bestViews'
import { caseAorta } from '@/sim/cath/quiz/caseDoc'
import { injectedSide } from '@/sim/cath/quiz/findings'
import { ZOOM_RANGE, type VesselPick } from '@/sim/cath/review/coronaryModel3d'
import type { LesionMarking } from '@/sim/cath/review/reviewMeshes'
import { CORONARY_COLORS } from '@/sim/cath/review/vesselTubes'
import { decodeState, encodeState } from '@/sim/cath/explore/shareUrl'
import {
  exploreAnatomy,
  exploreDoc,
  fitLesions,
  INITIAL_VIEW,
  MAX_LESIONS,
  newLesion,
  presentSegments,
  randomSeed,
  type DominanceChoice,
  type ExploreState
} from '@/sim/cath/explore/state'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import Explore3D from './Explore3D.vue'
import ExploreLesions from './ExploreLesions.vue'
import ExploreSegmentMenu from './ExploreSegmentMenu.vue'
import ExploreViewMenu from './ExploreViewMenu.vue'
import { useTouchGestures } from './useTouchGestures'

const t = useT()

/** 走行・病変を変えてから作り直すまでの待ち(スライダーを動かしている間に作り直しすぎない) */
const REBUILD_DELAY_MS = 120
/** URL を書き換えるまでの待ち */
const URL_DELAY_MS = 400
/** 押したとみなす、マウスの動きの上限(画素。指は useTouchGestures) */
const TAP_SLOP_PX = 6
/** 置いた病変を押したとみなす、区域の中の位置の差(%) */
const SAME_LESION_PCT = 25
/** メニューから置く病変の、区域の中の位置(%) */
const PLACE_PCT = 50

function _initialState(): ExploreState {
  return (
    decodeState(location.hash, randomSeed()) ?? {
      seed: randomSeed(),
      dominance: 'auto',
      lesions: [],
      angles: { ...INITIAL_VIEW.angles },
      vessel: INITIAL_VIEW.vessel,
      dual: false
    }
  )
}

const state = reactive<ExploreState>(_initialState())
const selected = ref<number | null>(state.lesions.length ? 0 : null)
/** 「前の走行に戻る」ための、前の種と優位の型 */
const previous = ref<{ seed: number; dominance: DominanceChoice }[]>([])

const anatomy = computed(() => exploreAnatomy(state.seed, state.dominance))
const dominance = computed<Dominance>(() => anatomy.value.anatomy.dominance)

/** いまの走行にある区域(病変の無い木から。コアを読み込むまでは null) */
const present = shallowRef<ReadonlySet<string> | null>(null)
const _ALL_SEGMENTS: ReadonlySet<string> = new Set(SEGMENT_LABELS.slice(1))
let _disposed = false
async function _refreshPresent(): Promise<void> {
  const next = anatomy.value
  await loadCathCore()
  if (_disposed || next !== anatomy.value) return
  const doc = exploreDoc(state.seed, next, [], INITIAL_VIEW)
  const model = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
  try {
    present.value = presentSegments(model.coronaryTree({ ...doc.anatomy, lesions: [] }).segments)
  } finally {
    model.dispose()
  }
}
watch(anatomy, () => void _refreshPresent(), { immediate: true })

const fitted = computed(() =>
  fitLesions(state.lesions, present.value ?? _ALL_SEGMENTS, dominance.value)
)

function _makeView() {
  const { active, activeIndex } = fitted.value
  const doc = exploreDoc(state.seed, anatomy.value, active, INITIAL_VIEW)
  const marking: LesionMarking = {
    list: active,
    selected: selected.value === null ? null : activeIndex.indexOf(selected.value)
  }
  return { doc, marking }
}
/** 画面に描く症例(走行・置いた病変)と病変の印。変えてから少し待って作り直す */
const view = shallowRef(_makeView())
let _rebuildTimer = 0
watch([anatomy, fitted, selected], () => {
  clearTimeout(_rebuildTimer)
  _rebuildTimer = window.setTimeout(() => (view.value = _makeView()), REBUILD_DELAY_MS)
})

// 造影
const canvas = ref<HTMLCanvasElement | null>(null)
const viewer = ref<HTMLElement | null>(null)
const drag = ref<HTMLElement | null>(null)
const visible = ref(true)
const fullscreen = useViewerFullscreen()
/** 指で触る端末(スマホ・タブレット)。全画面を既定にし、ジョイパッドを置く */
const coarse = ref(false)
/** 全画面の間の、操作のパネル(下から引き出す。横向きは右の列) */
const sheetOpen = ref(false)
/** 開いているメニュー(角度・病変を置く) */
const menu = ref<'views' | 'lesion' | null>(null)
function toggleMenu(next: 'views' | 'lesion'): void {
  menu.value = menu.value === next ? null : next
}
const toggles = reactive({ numbers: true, mainOnly: false, heart: true })
const scene = useCathScene(
  canvas,
  view.value.doc,
  computed(() => visible.value || fullscreen.active.value),
  { vessel: state.vessel, ...state.angles },
  { marks: computed(() => toggles.numbers) }
)
const { angles, vessel, state: sceneState, renderer, marks } = scene
const shown = computed(() => roundAngles(angles))
watch(view, next => scene.setDoc(next.doc))

const hasCto = computed(() => fitted.value.active.some(lesion => lesion.kind === 'cto'))
watch(
  () => state.dual && hasCto.value,
  on => scene.setDual(on),
  { immediate: true }
)
watch(shown, next => (state.angles = { ...next }))
watch(vessel, next => (state.vessel = next))

// 3D
const zoom = ref(1)
const square3d = ref<HTMLElement | null>(null)
const model3d = ref<ComponentPublicInstance<{
  pick(x: number, y: number): VesselPick | null
}> | null>(null)
const hover = shallowRef<VesselPick | null>(null)
const _zoomControl = {
  get: () => zoom.value,
  set: (next: number) => (zoom.value = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], next)))
}
const _inside3d = (x: number, y: number) => {
  const rect = square3d.value?.getBoundingClientRect()
  return rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    ? rect
    : null
}
const gestures = useViewerGestures(angles, (x, y) => (_inside3d(x, y) ? _zoomControl : null))
const input = useAngleInput(angles, () => true)

/** 3D の上の位置(clientX・clientY)の血管 */
function _pickAt(x: number, y: number): VesselPick | null {
  const rect = _inside3d(x, y)
  return rect ? (model3d.value?.pick(x - rect.left, y - rect.top) ?? null) : null
}

// 押す(マウス・ペン。ドラッグで回すのと、動いた距離で見分ける。指は下の useTouchGestures)
const _pointers = new Set<number>()
let _tap: { id: number; x: number; y: number } | null = null
function onDown(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  gestures.down(event)
  menu.value = null
  _pointers.add(event.pointerId)
  _tap = _pointers.size === 1 ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
  hover.value = null
}
let _hoverFrame = 0
function onMove(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  gestures.move(event)
  if (_tap?.id === event.pointerId) {
    if (Math.hypot(event.clientX - _tap.x, event.clientY - _tap.y) > TAP_SLOP_PX) _tap = null
  }
  // マウスを乗せているだけのとき、区域の番号を仮に出す
  if (event.pointerType !== 'mouse' || _pointers.size > 0) return
  const { clientX, clientY } = event
  if (_hoverFrame) return
  _hoverFrame = requestAnimationFrame(() => {
    _hoverFrame = 0
    hover.value = _pickAt(clientX, clientY)
  })
}
function onUp(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  gestures.up(event)
  _pointers.delete(event.pointerId)
  const tap = _tap?.id === event.pointerId ? _tap : null
  _tap = null
  if (tap && event.type === 'pointerup') _onTap(event.clientX, event.clientY)
}
function onLeave(): void {
  hover.value = null
}
const touch = useTouchGestures(angles, {
  zoomAt: (x, y) => (_inside3d(x, y) ? _zoomControl : null),
  onTap: (x, y) => _onTap(x, y),
  onTouch: () => (menu.value = null)
})

/** 押した血管: 同じ区域の近くに置いた病変があれば、一番近いものを選ぶ(新しくは置かない) */
function _onTap(x: number, y: number): void {
  const pick = _pickAt(x, y)
  if (!pick) return
  let nearest = -1
  let gap = SAME_LESION_PCT
  state.lesions.forEach((lesion, index) => {
    const distance = Math.abs(lesion.position_pct - pick.positionPct)
    if (lesion.segment === pick.segment && distance <= gap) {
      nearest = index
      gap = distance
    }
  })
  if (nearest < 0) return
  selectLesion(nearest)
  // 全画面では、選んだ病変を編集できるようパネルを開く
  sheetOpen.value = true
}

/** メニューで選んだ区域の真ん中に病変を置く */
function placeLesion(segment: string): void {
  menu.value = null
  if (state.lesions.length >= MAX_LESIONS) return
  state.lesions.push(newLesion(segment, PLACE_PCT))
  selectLesion(state.lesions.length - 1)
  sheetOpen.value = true
}

/** 病変を選ぶ(その冠動脈の側の造影にする。左右は同時に造影しない) */
function selectLesion(index: number): void {
  selected.value = index
  const lesion = state.lesions[index]
  if (lesion && !fitted.value.suspended.includes(index))
    scene.setVessel(injectedSide(lesion.segment))
}
function removeLesion(index: number): void {
  state.lesions.splice(index, 1)
  if (selected.value === null) return
  if (selected.value === index) selected.value = state.lesions.length ? 0 : null
  else if (selected.value > index) selected.value--
}
function updateLesion(index: number, lesion: LesionSpec): void {
  state.lesions[index] = lesion
}

// 走行
function newCourse(): void {
  previous.value = [...previous.value, { seed: state.seed, dominance: state.dominance }].slice(-20)
  state.seed = randomSeed()
}
function backCourse(): void {
  const last = previous.value.at(-1)
  if (!last) return
  previous.value = previous.value.slice(0, -1)
  state.seed = last.seed
  state.dominance = last.dominance
}
function setDominance(choice: DominanceChoice): void {
  if (choice === state.dominance) return
  previous.value = [...previous.value, { seed: state.seed, dominance: state.dominance }].slice(-20)
  state.dominance = choice
}
const DOMINANCE_CHOICES: { value: DominanceChoice; label: MessageKey }[] = [
  { value: 'auto', label: '自動' },
  { value: 'right', label: '右優位' },
  { value: 'balanced', label: 'バランス' },
  { value: 'left', label: '左優位' }
]
const DOMINANCE_NAMES: Record<Dominance, MessageKey> = {
  right: '右優位',
  balanced: 'バランス',
  left: '左優位'
}

// 角度
const tree = shallowRef<CoronaryTree | null>(null)
/** 選んだ病変がよく見える角度(いまの走行の形で) */
const best = computed<RankedView[]>(() => {
  const index = selected.value
  if (!tree.value || index === null) return []
  const at = fitted.value.activeIndex.indexOf(index)
  const lesion = view.value.doc.lesions[at]
  return at >= 0 && lesion ? bestViews(tree.value, lesion) : []
})
function goTo(next: CarmAngles & { vessel?: VesselName }): void {
  Object.assign(angles, { lao: next.lao, cranial: next.cranial })
  if (next.vessel) scene.setVessel(next.vessel)
}
/** メニューから角度を選んだ(メニューを閉じる) */
function chooseView(next: CarmAngles & { vessel?: VesselName }): void {
  goTo(next)
  menu.value = null
}
const step = (delta: number) => _zoomControl.set(zoom.value * 1.5 ** delta)

// リンク
let _urlTimer = 0
watch(
  state,
  () => {
    clearTimeout(_urlTimer)
    _urlTimer = window.setTimeout(
      () => history.replaceState(history.state, '', `#${encodeState(state)}`),
      URL_DELAY_MS
    )
  },
  { deep: true }
)
const copied = ref<'idle' | 'done' | 'failed'>('idle')
let _copiedTimer = 0
async function copyLink(): Promise<void> {
  history.replaceState(history.state, '', `#${encodeState(state)}`)
  try {
    await navigator.clipboard.writeText(location.href)
    copied.value = 'done'
  } catch {
    copied.value = 'failed'
  }
  clearTimeout(_copiedTimer)
  _copiedTimer = window.setTimeout(() => (copied.value = 'idle'), 2500)
}
/** 同じタブで別のリンクを開いたとき(# だけ変わる)は、その状態にする */
function _onHashChange(): void {
  const next = decodeState(location.hash, state.seed)
  if (!next) return
  Object.assign(state, next)
  selected.value = next.lesions.length ? 0 : null
  goTo({ ...next.angles, vessel: next.vessel })
}

function toggleFullscreen(): void {
  fullscreen.toggle()
  viewer.value?.focus({ preventScroll: true })
}

/** 層だけの全画面のとき、最初の操作でブラウザの全画面にも入る(操作の中でしか入れない) */
function upgradeFullscreen(): void {
  fullscreen.upgrade()
}

let _observer: IntersectionObserver | null = null
let _detachTouch: (() => void) | null = null
onMounted(() => {
  window.addEventListener('hashchange', _onHashChange)
  _observer = new IntersectionObserver(([entry]) => (visible.value = !!entry?.isIntersecting))
  if (viewer.value) _observer.observe(viewer.value)
  if (drag.value) _detachTouch = touch.attach(drag.value)
  coarse.value = matchMedia('(pointer: coarse)').matches
  if (coarse.value) void fullscreen.enter({ native: false })
})
onBeforeUnmount(() => {
  _detachTouch?.()
  _disposed = true
  clearTimeout(_rebuildTimer)
  clearTimeout(_urlTimer)
  clearTimeout(_copiedTimer)
  cancelAnimationFrame(_hoverFrame)
  window.removeEventListener('hashchange', _onHashChange)
  _observer?.disconnect()
})

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`
const LEGEND: { color: string; label: string }[] = [
  { color: hex(CORONARY_COLORS.lad), label: 'LMT・LAD' },
  { color: hex(CORONARY_COLORS.lcx), label: 'LCx' },
  { color: hex(CORONARY_COLORS.rca), label: 'RCA' }
]
const TOGGLES: { key: keyof typeof toggles; icon: string; label: MessageKey }[] = [
  { key: 'numbers', icon: mdiPound, label: '番号' },
  { key: 'mainOnly', icon: mdiSourceBranch, label: '主要血管' },
  { key: 'heart', icon: mdiHeartOutline, label: '心臓' }
]
const tool = (on: boolean) => [
  'flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition disabled:opacity-40',
  on
    ? 'border-teal-600 bg-teal-600 text-white'
    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
]
/** ジョイパッドの上のメニューのボタン(指の端末) */
const fab = (on: boolean) => [
  'relative flex h-11 w-24 items-center justify-center gap-1 rounded-full text-xs font-bold text-white ring-1 backdrop-blur-sm transition',
  on ? 'bg-teal-600 ring-teal-300' : 'bg-slate-900/70 ring-white/30'
]
/**
 * 正方形の 1 辺。縦向きは 2 つを縦に、横向きは横に並べる。
 * 全画面では、画像の欄(パネルを開くと狭まる)いっぱいに(コンテナの単位。p-2 と gap-2 を引く)
 */
const squareClass = computed(() =>
  fullscreen.active.value
    ? 'portrait:w-[min(calc(100cqw-1rem),calc((100cqh-1.5rem)/2))] landscape:w-[min(calc((100cqw-1.5rem)/2),calc(100cqh-1rem))]'
    : 'portrait:w-[min(100%,calc((100dvh-7.5rem)/2))] landscape:w-[min(calc(50%-0.25rem),calc(100dvh-12rem))]'
)
</script>

<template>
  <section class="space-y-3" data-testid="cath-explore">
    <!-- 走行(全画面の間はパネルへ移す) -->
    <Teleport defer to="#cath-explore-sheet" :disabled="!fullscreen.active.value">
      <div
        class="flex flex-wrap items-center gap-2 max-sm:px-2"
        data-testid="cath-explore-course-bar"
      >
        <button
          type="button"
          :class="tool(true)"
          data-track="cath_explore_course"
          data-testid="cath-explore-new-course"
          @click="newCourse"
        >
          <SvgIcon :path="mdiShuffleVariant" :size="16" />
          {{ t('走行を変える') }}
        </button>
        <button
          type="button"
          :class="tool(false)"
          :disabled="!previous.length"
          :aria-label="t('前の走行に戻る')"
          :title="t('前の走行に戻る')"
          data-testid="cath-explore-back-course"
          @click="backCourse"
        >
          <SvgIcon :path="mdiArrowULeftTop" :size="16" />
        </button>
        <div
          class="flex rounded-lg border border-slate-300 bg-white p-0.5"
          role="radiogroup"
          :aria-label="t('優位の型')"
        >
          <button
            v-for="item in DOMINANCE_CHOICES"
            :key="item.value"
            type="button"
            role="radio"
            :aria-checked="state.dominance === item.value"
            :class="[
              'rounded-md px-2 py-0.5 text-xs font-bold transition',
              state.dominance === item.value
                ? 'bg-teal-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            ]"
            :data-testid="`cath-explore-dominance-${item.value}`"
            @click="setDominance(item.value)"
          >
            {{ t(item.label) }}
          </button>
        </div>
        <p class="font-num text-xs text-slate-600" data-testid="cath-explore-course">
          {{ t('走行 {seed}', { seed: state.seed }) }} · {{ t(DOMINANCE_NAMES[dominance]) }}
        </p>
        <span class="flex-1" />
        <button
          type="button"
          :class="tool(copied === 'done')"
          data-track="cath_explore_share"
          data-testid="cath-explore-copy"
          @click="copyLink"
        >
          <SvgIcon :path="copied === 'done' ? mdiCheck : mdiLinkVariant" :size="16" />
          {{
            copied === 'done'
              ? t('コピーしました')
              : copied === 'failed'
                ? t('コピーできませんでした。アドレス欄の URL を共有してください')
                : t('リンクをコピー')
          }}
        </button>
      </div>
    </Teleport>

    <!-- 造影と 3D(同じ角度) -->
    <div
      ref="viewer"
      :class="[
        'bg-slate-950 text-white outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
        fullscreen.active.value
          ? 'fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col'
          : 'relative scroll-mt-16 sm:rounded-lg'
      ]"
      tabindex="0"
      role="region"
      :aria-label="t('造影と冠動脈の 3D')"
      data-testid="cath-explore-viewer"
      :data-fullscreen="fullscreen.active.value"
      @keydown="input.onKey"
      @pointerup.capture="upgradeFullscreen"
    >
      <div class="flex flex-wrap items-center gap-1.5 px-2 pt-2 text-xs">
        <p
          class="font-num min-w-0 flex-1 text-sm font-bold whitespace-nowrap max-sm:basis-full"
          data-testid="cath-explore-angle"
        >
          {{ angleLabel(shown) }} · {{ vessel === 'lca' ? 'LCA' : 'RCA' }}
        </p>
        <div class="flex gap-1" role="radiogroup" :aria-label="t('造影する冠動脈')">
          <button
            v-for="item in ['lca', 'rca'] as const"
            :key="item"
            type="button"
            role="radio"
            :aria-checked="vessel === item"
            :class="[
              'font-num rounded-md px-2 py-1 font-bold',
              vessel === item ? 'bg-teal-500 text-white' : 'bg-white/10 text-white/80'
            ]"
            :data-testid="`cath-explore-vessel-${item}`"
            @click="scene.setVessel(item)"
          >
            {{ item === 'lca' ? 'LCA' : 'RCA' }}
          </button>
        </div>
        <button
          v-for="item in TOGGLES"
          :key="item.key"
          type="button"
          :aria-pressed="toggles[item.key]"
          :class="[
            'flex items-center gap-1 rounded-md px-2 py-1 font-bold',
            toggles[item.key] ? 'bg-teal-500 text-white' : 'bg-white/10 text-white/80'
          ]"
          :data-testid="`cath-explore-toggle-${item.key}`"
          @click="toggles[item.key] = !toggles[item.key]"
        >
          <SvgIcon :path="item.icon" :size="14" />
          <span class="max-sm:sr-only">{{ t(item.label) }}</span>
        </button>
        <button
          type="button"
          class="rounded-md bg-white/10 p-1 text-white/80 disabled:opacity-40"
          :disabled="zoom <= ZOOM_RANGE[0]"
          :aria-label="t('離す')"
          @click="step(-1)"
        >
          <SvgIcon :path="mdiMagnifyMinusOutline" :size="16" />
        </button>
        <button
          type="button"
          class="rounded-md bg-white/10 p-1 text-white/80 disabled:opacity-40"
          :disabled="zoom >= ZOOM_RANGE[1]"
          :aria-label="t('近づける')"
          @click="step(1)"
        >
          <SvgIcon :path="mdiMagnifyPlusOutline" :size="16" />
        </button>
        <button
          type="button"
          class="rounded-md bg-white/10 p-1 text-white/80"
          :aria-label="fullscreen.active.value ? t('全画面を終える') : t('全画面で表示')"
          :title="fullscreen.active.value ? t('全画面を終える') : t('全画面で表示')"
          data-testid="cath-explore-fullscreen"
          @click="toggleFullscreen"
        >
          <SvgIcon :path="fullscreen.active.value ? mdiFullscreenExit : mdiFullscreen" :size="16" />
        </button>
      </div>
      <div
        :class="
          fullscreen.active.value
            ? 'flex min-h-0 flex-1 portrait:flex-col landscape:flex-row'
            : 'flex'
        "
      >
        <div class="flex min-h-0 min-w-0 flex-1">
          <div
            :class="
              fullscreen.active.value
                ? 'relative min-h-0 min-w-0 flex-1 [container-type:size]'
                : 'relative min-w-0 flex-1'
            "
          >
            <div
              ref="drag"
              :class="[
                'flex cursor-grab items-center justify-center gap-2 p-2 select-none active:cursor-grabbing portrait:flex-col landscape:flex-row',
                fullscreen.active.value ? 'absolute inset-0 touch-none' : 'touch-pan-x touch-pan-y'
              ]"
              data-testid="cath-explore-drag"
              @pointerdown="onDown"
              @pointermove="onMove"
              @pointerup="onUp"
              @pointercancel="onUp"
              @pointerleave="onLeave"
              @wheel="gestures.wheel"
            >
              <div
                :class="['relative aspect-square shrink-0 landscape:order-2', squareClass]"
                data-testid="cath-explore-xray"
              >
                <canvas
                  ref="canvas"
                  width="512"
                  height="512"
                  class="absolute inset-0 block h-full w-full"
                  role="img"
                  :aria-label="t('冠動脈造影の透視。ドラッグか矢印キーで C アームの角度を変えます')"
                />
                <span
                  v-for="mark in marks"
                  :key="mark.label"
                  class="font-num pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-slate-900/60 px-1 text-[11px] font-bold text-white/90"
                  :style="{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }"
                  data-testid="cath-explore-xray-mark"
                  >#{{ mark.label }}</span
                >
                <p
                  v-if="sceneState !== 'ready'"
                  class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80"
                >
                  {{
                    sceneState === 'loading'
                      ? t('準備しています…')
                      : sceneState === 'unsupported'
                        ? t('この端末では造影をその場で描けません。')
                        : sceneState === 'lost'
                          ? t('表示が止まりました。戻らないときはページを読み込み直してください。')
                          : t('造影を始められませんでした。')
                  }}
                </p>
              </div>
              <div
                ref="square3d"
                :class="['relative aspect-square shrink-0 landscape:order-1', squareClass]"
                data-testid="cath-explore-3d-pane"
              >
                <Explore3D
                  ref="model3d"
                  class="absolute inset-0"
                  :doc="view.doc"
                  :marking="view.marking"
                  :angles="shown"
                  :zoom="zoom"
                  :heart="toggles.heart"
                  :numbers="toggles.numbers"
                  :main-only="toggles.mainOnly"
                  :renderer="renderer"
                  :hover="hover"
                  @built="next => (tree = next)"
                />
                <ul
                  class="pointer-events-none absolute bottom-1 left-1 flex gap-2 rounded bg-slate-900/60 px-1.5 py-0.5 text-[10px] font-bold"
                >
                  <li v-for="item in LEGEND" :key="item.label" class="flex items-center gap-1">
                    <span class="h-2 w-2 rounded-full" :style="{ background: item.color }" />
                    {{ item.label }}
                  </li>
                </ul>
              </div>
            </div>
            <!-- 角度・病変を置くのメニュー(指の端末はジョイパッドの左、PC は右上に開く) -->
            <div
              v-if="menu"
              :class="[
                'absolute z-20 max-h-[min(30rem,calc(100cqh-1rem))] w-[min(17rem,calc(100%-1rem))] overflow-y-auto overscroll-contain rounded-xl bg-slate-900/95 p-3 shadow-xl ring-1 ring-white/15 backdrop-blur',
                coarse ? 'right-[calc(96px+1rem)] bottom-2' : 'top-2 right-2'
              ]"
              data-testid="cath-explore-menu"
            >
              <ExploreViewMenu
                v-if="menu === 'views'"
                :best="best"
                :shown="shown"
                :vessel="vessel"
                :columns="2"
                @go="chooseView"
              />
              <ExploreSegmentMenu
                v-else
                :present="present"
                :lesions="state.lesions"
                @place="placeLesion"
              />
            </div>
            <!-- 指の端末: ジョイパッドと、その上のメニューのボタン(回す操作とは別の要素にして、押しても回らない) -->
            <div
              v-if="coarse"
              class="absolute right-2 bottom-2 z-10 flex flex-col items-center gap-2"
            >
              <button
                type="button"
                :class="fab(menu === 'lesion')"
                :aria-expanded="menu === 'lesion'"
                data-testid="cath-explore-menu-lesion"
                @click="toggleMenu('lesion')"
              >
                <SvgIcon :path="mdiMapMarkerPlusOutline" :size="16" />
                {{ t('病変を置く') }}
              </button>
              <button
                type="button"
                :class="fab(menu === 'views')"
                :aria-expanded="menu === 'views'"
                data-testid="cath-explore-menu-views"
                @click="toggleMenu('views')"
              >
                <SvgIcon :path="mdiAngleAcute" :size="16" />
                {{ t('角度') }}
                <span
                  v-if="best.length"
                  class="absolute -top-0.5 right-1 text-[11px] text-yellow-300"
                  aria-hidden="true"
                  >★</span
                >
              </button>
              <JoyPad overlay :size="96" @move="input.padMove" />
            </div>
          </div>
          <!-- PC: 画像の右の縦の列(病変を置く・角度。よく使うので常に出す) -->
          <div
            v-if="!coarse"
            class="relative w-40 shrink-0 border-l border-white/10"
            data-testid="cath-explore-side"
          >
            <div class="absolute inset-0 space-y-3 overflow-y-auto p-2">
              <button
                type="button"
                :class="[
                  'flex w-full items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-bold text-white transition',
                  menu === 'lesion' ? 'bg-teal-500' : 'bg-teal-600 hover:bg-teal-500'
                ]"
                :aria-expanded="menu === 'lesion'"
                data-testid="cath-explore-menu-lesion"
                @click="toggleMenu('lesion')"
              >
                <SvgIcon :path="mdiMapMarkerPlusOutline" :size="16" />
                {{ t('病変を置く') }}
              </button>
              <ExploreViewMenu :best="best" :shown="shown" :vessel="vessel" @go="goTo" />
            </div>
          </div>
        </div>
        <!-- 全画面の間の操作のパネル(縦向きは下、横向きは右の列) -->
        <div
          v-show="fullscreen.active.value && sheetOpen"
          class="min-h-0 overflow-y-auto overscroll-contain bg-white text-slate-900 portrait:h-[45%] portrait:rounded-t-xl landscape:w-[min(22rem,42%)]"
          data-testid="cath-explore-sheet"
        >
          <div id="cath-explore-sheet" class="space-y-3 p-3" />
        </div>
      </div>
      <div
        v-if="fullscreen.active.value"
        class="flex items-center gap-2 border-t border-white/10 px-2 py-1.5"
      >
        <button
          type="button"
          class="flex shrink-0 items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-white"
          :aria-expanded="sheetOpen"
          aria-controls="cath-explore-sheet"
          data-testid="cath-explore-sheet-toggle"
          @click="sheetOpen = !sheetOpen"
        >
          <SvgIcon :path="sheetOpen ? mdiChevronDown : mdiChevronUp" :size="16" />
          {{ t('走行・病変') }}
          <span v-if="state.lesions.length" class="font-num rounded-full bg-teal-500 px-1.5">{{
            state.lesions.length
          }}</span>
        </button>
        <p class="min-w-0 flex-1 truncate text-[11px] text-white/70">
          {{
            coarse ? t('2 本指で回す・ピンチで近づける') : t('ドラッグで回す・ホイールで近づける')
          }}
        </p>
      </div>
    </div>
    <p class="text-center text-xs text-slate-500 max-sm:px-3">
      {{
        coarse
          ? t(
              '2 本指で回し、ピンチ(3D の上)で近づけます。ジョイパッドでも回せます。角度と病変は右下のボタンから選びます。'
            )
          : t(
              'マウスのドラッグで回し、ホイール(3D の上)で近づけます。矢印キーとスライダーも使えます。角度は右の列、病変は「病変を置く」から選びます。'
            )
      }}
      {{ t('3D は透視と同じ向き(検出器の側から見た向き)です。') }}
    </p>

    <!-- 角度のスライダー(PC)・病変(全画面の間はパネルへ移す) -->
    <Teleport defer to="#cath-explore-sheet" :disabled="!fullscreen.active.value">
      <AngleSliders
        v-if="!coarse"
        class="max-w-md max-lg:hidden"
        :angles="shown"
        @change="next => Object.assign(angles, next)"
      />

      <ExploreLesions
        class="max-sm:px-2"
        :lesions="state.lesions"
        :selected="selected"
        :suspended="fitted.suspended"
        :present="present"
        :dominance="dominance"
        :dual="state.dual"
        @select="selectLesion"
        @remove="removeLesion"
        @update="updateLesion"
        @dual="on => (state.dual = on)"
      />
    </Teleport>
  </section>
</template>
