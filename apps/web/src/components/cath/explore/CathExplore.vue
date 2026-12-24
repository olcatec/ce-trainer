<script setup lang="ts">
/**
 * 心カテマスターの「バーチャル冠動脈」(2026-12-16 オーナー決定)。
 * 造影(透視)と冠動脈の 3D を常に並べ(PC・横向きは左に 3D・右に造影、縦向きは上に造影・下に 3D)、同じ角度で回す。
 * 病変と冠動脈の走行の操作は 3D の中で完結させる(3D の左上の「病変」「走行」から重ねて開く)。
 * 病変は区域の番号 → 種類(全部をカテゴリごとに並べる)を選んで置く。1 つの区域に 1 つ、長さ・位置・偏心はランダム
 * (lesionCatalog.ts)。3D の上で置いた病変を押すと選ぶ(よく見える角度を出す)。
 * 角度はよく使うので、PC は画像の右の縦の列、指の端末はジョイパッドの上の「角度」のメニューから選ぶ。
 * 走行は「走行を変える」で種から作り直し(優位の型は固定もできる)、病変は同じ区域・位置に残る。
 * 状態は URL の # の後ろに載せる(リンクで共有。サーバーには保存しない)。点数・記録は無い。
 * WebGL のコンテキストは造影の 1 つだけ(3D は借りて描く)。
 * スマホ・タブレット(指で触る端末)は、開いたら全画面(重ねた層。最初の操作でブラウザの全画面にも入る)。
 * 指では 2 本指で回し(1 本指はページのスクロールと、置いた病変を押して選ぶ)、ジョイパッドも置く。
 * C アーム(患者と C アームの 3D)も同じ 3D の欄に出す(2026-12-17 オーナー指示)。PC は 3D の右下に重ね、
 * 指の端末は 3D の右上で冠動脈と切り替える(同時に描くとスマホで不安定なため。CathStage の ROOM_ON_PHONE)
 */
import {
  mdiAngleAcute,
  mdiCheck,
  mdiFullscreen,
  mdiFullscreenExit,
  mdiLinkVariant,
  mdiMagnifyMinusOutline,
  mdiMagnifyPlusOutline,
  mdiMapMarkerPlusOutline,
  mdiPound,
  mdiRotate3dVariant,
  mdiShuffleVariant,
  mdiSourceBranch,
  mdiSwapHorizontal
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
import ExploreQuickLink from '@/components/ui/ExploreQuickLink.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CathApproach from '@/components/cath/CathApproach.vue'
import CinePlaybackControls from '@/components/cath/CinePlaybackControls.vue'
import AngleSliders from '@/components/cath/play/AngleSliders.vue'
import CarmView from '@/components/cath/play/CarmView.vue'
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
import { roundAngles } from '@/sim/cath/quiz/angleControl'
import { bestViews, type RankedView } from '@/sim/cath/quiz/bestViews'
import { caseAorta, type CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { injectedSide } from '@/sim/cath/quiz/findings'
import { ZOOM_RANGE, type VesselPick } from '@/sim/cath/review/coronaryModel3d'
import type { LesionMarking } from '@/sim/cath/review/reviewMeshes'
import { segmentGroup, type VesselFocus } from '@/sim/cath/review/vesselFocus'
import VesselFocusBar from '@/components/cath/VesselFocusBar.vue'
import RotationHint from '@/components/cath/RotationHint.vue'
import PatientDirections from '@/components/cath/PatientDirections.vue'
import { buildLesion, type LesionPreset } from '@/sim/cath/explore/lesionCatalog'
import { decodeState, encodeState } from '@/sim/cath/explore/shareUrl'
import {
  exploreAnatomy,
  exploreDoc,
  fitLesions,
  INITIAL_VIEW,
  presentSegments,
  randomSeed,
  setLesion,
  type DominanceChoice,
  type ExploreState
} from '@/sim/cath/explore/state'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import Explore3D from './Explore3D.vue'
import ExploreCourseMenu from './ExploreCourseMenu.vue'
import ExploreLesionMenu from './ExploreLesionMenu.vue'
import ExploreViewMenu from './ExploreViewMenu.vue'

const t = useT()

/** 走行・病変を変えてから作り直すまでの待ち(スライダーを動かしている間に作り直しすぎない) */
const REBUILD_DELAY_MS = 120
/** URL を書き換えるまでの待ち */
const URL_DELAY_MS = 400
/** 置いた病変を押したとみなす、区域の中の位置の差(%) */
const SAME_LESION_PCT = 25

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

/** doc を作ったときの走行と病変(選んだ病変だけが変わったときは doc を使い回し、造影と 3D の木を作り直さない) */
let _madeFrom: { anatomy: unknown; fitted: unknown } | null = null
function _makeView(previous?: { doc: CathCaseDoc }) {
  const { active, activeIndex } = fitted.value
  const same = _madeFrom?.anatomy === anatomy.value && _madeFrom?.fitted === fitted.value
  const doc =
    same && previous ? previous.doc : exploreDoc(state.seed, anatomy.value, active, INITIAL_VIEW)
  _madeFrom = { anatomy: anatomy.value, fitted: fitted.value }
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
  _rebuildTimer = window.setTimeout(() => (view.value = _makeView(view.value)), REBUILD_DELAY_MS)
})

// 造影
const canvas = ref<HTMLCanvasElement | null>(null)
const viewer = ref<HTMLElement | null>(null)
const drag = ref<HTMLElement | null>(null)
const visible = ref(true)
const fullscreen = useViewerFullscreen()
/** 指で触る端末(スマホ・タブレット)。全画面を既定にし、ジョイパッドを置く */
const coarse = ref(false)
/** 開いているメニュー(角度・病変・走行) */
type Menu = 'views' | 'lesion' | 'course'
const menu = ref<Menu | null>(null)
function toggleMenu(next: Menu): void {
  menu.value = menu.value === next ? null : next
}
const focus = ref<VesselFocus>(null)
const toggles = reactive({ numbers: true, mainOnly: false, carm: true })
/** 指の端末で 3D の欄に出すもの(冠動脈か C アームか) */
const pane = ref<'coronary' | 'carm'>('coronary')
const showingCarm = computed(() => coarse.value && pane.value === 'carm')
function setPane(next: 'coronary' | 'carm'): void {
  pane.value = next
  menu.value = null
  hover.value = null
}
const scene = useCathScene(
  canvas,
  view.value.doc,
  computed(() => visible.value || fullscreen.active.value),
  { vessel: state.vessel, ...state.angles },
  { marks: computed(() => toggles.numbers) }
)
const { angles, vessel, state: sceneState, renderer, marks } = scene
const shown = computed(() => roundAngles(angles))
watch(view, (next, previous) => {
  if (next.doc !== previous.doc) scene.setDoc(next.doc)
})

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
  pickGroup(x: number, y: number): VesselFocus
}> | null>(null)
const hover = shallowRef<VesselPick | null>(null)
/** PC の 3D の右下に重ねた C アーム(その上では血管を選ばない) */
const carmInset = ref<HTMLElement | null>(null)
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
const gestures = useViewerGestures(drag, angles, {
  zoomAt: (x, y) => (_inside3d(x, y) ? _zoomControl : null),
  onTap: _onTap,
  onTouch: () => (menu.value = null)
})
const input = useAngleInput(angles, () => true)

/** 3D の上の位置(clientX・clientY)の血管 */
function _coronaryRect(x: number, y: number) {
  if (showingCarm.value) return null
  const inset = carmInset.value?.getBoundingClientRect()
  if (inset && x >= inset.left && x <= inset.right && y >= inset.top && y <= inset.bottom)
    return null
  return _inside3d(x, y)
}
function _pickAt(x: number, y: number): VesselPick | null {
  const rect = _coronaryRect(x, y)
  return rect ? (model3d.value?.pick(x - rect.left, y - rect.top) ?? null) : null
}

// 押す(マウス・ペン。ドラッグで回すのと、動いた距離で見分ける。指は useTouchGestures)
const _pointers = new Set<number>()
function onDown(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  // 右・中のボタンでは押した扱いにしない(回すのも左だけ)
  if (event.pointerType === 'mouse' && event.button !== 0) return
  gestures.down(event)
  menu.value = null
  _pointers.add(event.pointerId)
  hover.value = null
}
let _hoverFrame = 0
function onMove(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  gestures.move(event)
  // マウスを乗せているだけのとき、区域の番号を仮に出す
  if (event.pointerType !== 'mouse' || _pointers.size > 0) return
  const { clientX, clientY } = event
  if (_hoverFrame) return
  _hoverFrame = requestAnimationFrame(() => {
    _hoverFrame = 0
    const pick = _pickAt(clientX, clientY)
    hover.value = pick && focus.value && segmentGroup(pick.segment) !== focus.value ? null : pick
  })
}
function onUp(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  gestures.up(event)
  _pointers.delete(event.pointerId)
}
function onLeave(): void {
  hover.value = null
}

/** 押した血管: 同じ区域の近くに置いた病変があれば、一番近いものを選ぶ(新しくは置かない) */
function _onTap(x: number, y: number): void {
  const rect = _coronaryRect(x, y)
  if (!rect) return
  hover.value = null
  const group = model3d.value?.pickGroup(x - rect.left, y - rect.top)
  if (group) focus.value = focus.value === group ? null : group
  const pick = _pickAt(x, y)
  if (!pick || (group && group !== segmentGroup(pick.segment))) return
  let nearest = -1
  let gap = SAME_LESION_PCT
  state.lesions.forEach((lesion, index) => {
    const distance = Math.abs(lesion.position_pct - pick.positionPct)
    if (lesion.segment === pick.segment && distance <= gap) {
      nearest = index
      gap = distance
    }
  })
  if (nearest >= 0) selectLesion(nearest)
}

/** メニューで選んだ区域に、選んだ種類の病変を置く(その区域の病変は置き換える) */
function placeLesion(segment: string, preset: LesionPreset): void {
  menu.value = null
  selectLesion(setLesion(state.lesions, buildLesion(preset, segment, dominance.value)))
}
function removeSegment(segment: string): void {
  const index = state.lesions.findIndex(lesion => lesion.segment === segment)
  if (index >= 0) removeLesion(index)
}
function clearLesions(): void {
  state.lesions.splice(0)
  selected.value = null
}

/** 病変を選ぶ(その冠動脈の側の造影にする。左右は同時に造影しない) */
function selectLesion(index: number): void {
  selected.value = index
  const lesion = state.lesions[index]
  if (lesion && !fitted.value.suspended.includes(index)) {
    if (focus.value) focus.value = segmentGroup(lesion.segment)
    scene.setVessel(injectedSide(lesion.segment))
  }
}
function removeLesion(index: number): void {
  state.lesions.splice(index, 1)
  if (selected.value === null) return
  if (selected.value === index) selected.value = state.lesions.length ? 0 : null
  else if (selected.value > index) selected.value--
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

// 角度
const tree = shallowRef<CoronaryTree | null>(null)
/** 選んだ病変がよく見える角度(いまの走行の形で) */
const best = computed<RankedView[]>(() => {
  // doc と同じ時点で決めた番号を使う(fitted はすぐ変わり、doc は間引いて作るので、その間ずれる)
  const at = view.value.marking.selected
  if (!tree.value || at === null || at < 0) return []
  const lesion = view.value.doc.lesions[at]
  return lesion ? bestViews(tree.value, lesion) : []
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
function upgradeFullscreen(event: PointerEvent): void {
  // 終了とページ移動では、ブラウザの全画面に入らない
  if ((event.target as Element | null)?.closest('a, [data-testid="cath-explore-fullscreen"]'))
    return
  fullscreen.upgrade()
}

let _observer: IntersectionObserver | null = null
onMounted(() => {
  window.addEventListener('hashchange', _onHashChange)
  _observer = new IntersectionObserver(([entry]) => (visible.value = !!entry?.isIntersecting))
  if (viewer.value) _observer.observe(viewer.value)
  coarse.value = matchMedia('(pointer: coarse)').matches
  if (coarse.value) void fullscreen.enter({ native: false })
})
onBeforeUnmount(() => {
  _disposed = true
  clearTimeout(_rebuildTimer)
  clearTimeout(_urlTimer)
  clearTimeout(_copiedTimer)
  cancelAnimationFrame(_hoverFrame)
  window.removeEventListener('hashchange', _onHashChange)
  _observer?.disconnect()
})

const TOGGLES: { key: keyof typeof toggles; icon: string; label: MessageKey }[] = [
  { key: 'numbers', icon: mdiPound, label: '番号' },
  { key: 'mainOnly', icon: mdiSourceBranch, label: '主要血管' },
  { key: 'carm', icon: mdiRotate3dVariant, label: 'C アーム' }
]
/** 上の帯の表示の切り替え(C アームの重ね表示は PC だけ。指の端末は 3D の右上で切り替える) */
const toggleItems = computed(() => TOGGLES.filter(item => item.key !== 'carm' || !coarse.value))
/** 上の帯のボタン */
const bar = (on: boolean) => [
  'flex items-center gap-1 rounded-md px-2 py-1 font-bold disabled:opacity-40',
  on ? 'bg-sim-700 text-white' : 'text-slate-300 hover:bg-white/10'
]
/** 3D の左上の「病変」「走行」のボタン */
const paneButton = (on: boolean) => [
  'flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold text-white ring-1 backdrop-blur-sm transition',
  on ? 'bg-sim-600 ring-sim-300' : 'bg-slate-900/70 ring-white/30 hover:bg-slate-800/80'
]
/** ジョイパッドの上のメニューのボタン(指の端末) */
const fab = (on: boolean) => [
  'relative flex h-11 w-24 items-center justify-center gap-1 rounded-full text-xs font-bold text-white ring-1 backdrop-blur-sm transition',
  on ? 'bg-sim-600 ring-sim-300' : 'bg-slate-900/70 ring-white/30'
]
/**
 * 正方形の 1 辺。縦向きは 2 つを縦に、横向きは横に並べる。
 * 全画面では、画像の欄いっぱいに(コンテナの単位。p-2 と gap-2 を引く)
 */
const squareClass = computed(() =>
  fullscreen.active.value
    ? 'portrait:w-[min(calc(100cqw-1rem),calc((100cqh-1.5rem)/2))] landscape:w-[min(calc((100cqw-1.5rem)/2),calc(100cqh-1rem))]'
    : 'portrait:w-[min(100%,calc((100dvh-7.5rem)/2))] landscape:w-[calc(50%-0.25rem)] landscape:max-w-[calc(100dvh-12rem)] lg:landscape:max-w-[calc(100dvh-14rem)]'
)
</script>

<template>
  <section class="space-y-3" data-testid="cath-explore">
    <!-- 造影と 3D(同じ角度) -->
    <div
      ref="viewer"
      :class="[
        'bg-slate-950 text-white outline-none focus-visible:ring-2 focus-visible:ring-sim-500',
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
        <div class="flex basis-full items-center gap-1 sm:contents">
          <p
            class="font-num flex-1 text-sm font-bold max-[440px]:text-xs sm:min-w-40 lg:mr-3 lg:flex-none"
            data-testid="cath-explore-angle"
          >
            {{ angleLabel(shown) }} · {{ vessel === 'lca' ? 'LCA' : 'RCA' }}
          </p>
          <CinePlaybackControls
            v-model="scene.paused.value"
            :disabled="sceneState !== 'ready'"
            data-testid="cath-explore-pause"
            @step="scene.stepFrame"
          />
          <div class="ml-1 border-l border-white/20 pl-2 sm:order-1 sm:ml-auto lg:pl-4">
            <ExploreQuickLink sim="cath" placement="toolbar" class="h-9" />
          </div>
        </div>
        <div
          class="flex rounded-lg bg-white/10 p-0.5"
          role="radiogroup"
          :aria-label="t('造影する冠動脈')"
        >
          <button
            v-for="item in ['lca', 'rca'] as const"
            :key="item"
            type="button"
            role="radio"
            :aria-checked="vessel === item"
            :class="['font-num', bar(vessel === item)]"
            :data-testid="`cath-explore-vessel-${item}`"
            @click="scene.setVessel(item)"
          >
            {{ item === 'lca' ? 'LCA' : 'RCA' }}
          </button>
        </div>
        <CathApproach v-model="scene.approach.value" dark />
        <button
          v-if="hasCto"
          type="button"
          :aria-pressed="state.dual"
          :class="bar(state.dual)"
          :title="t('両側同時の造影(反対側にもカテーテルをかけて注入する)')"
          data-testid="cath-explore-dual"
          @click="state.dual = !state.dual"
        >
          <SvgIcon :path="mdiSwapHorizontal" :size="14" />
          <span class="max-sm:sr-only">{{ t('両側同時') }}</span>
        </button>
        <button
          v-for="item in toggleItems"
          :key="item.key"
          type="button"
          :aria-pressed="toggles[item.key]"
          :class="bar(toggles[item.key])"
          :data-testid="`cath-explore-toggle-${item.key}`"
          @click="toggles[item.key] = !toggles[item.key]"
        >
          <SvgIcon :path="item.icon" :size="14" />
          <span class="max-sm:sr-only">{{ t(item.label) }}</span>
        </button>
        <button
          type="button"
          class="rounded-md p-1 text-white/80 hover:bg-white/10 disabled:opacity-40"
          :disabled="zoom <= ZOOM_RANGE[0]"
          :aria-label="t('離す')"
          @click="step(-1)"
        >
          <SvgIcon :path="mdiMagnifyMinusOutline" :size="16" />
        </button>
        <button
          type="button"
          class="rounded-md p-1 text-white/80 hover:bg-white/10 disabled:opacity-40"
          :disabled="zoom >= ZOOM_RANGE[1]"
          :aria-label="t('近づける')"
          @click="step(1)"
        >
          <SvgIcon :path="mdiMagnifyPlusOutline" :size="16" />
        </button>
        <button
          type="button"
          :class="[bar(copied === 'done'), 'p-1']"
          :aria-label="t('リンクをコピー')"
          :title="t('リンクをコピー')"
          data-track="cath_explore_share"
          data-testid="cath-explore-copy"
          @click="copyLink"
        >
          <SvgIcon :path="copied === 'done' ? mdiCheck : mdiLinkVariant" :size="16" />
        </button>
        <button
          type="button"
          class="rounded-md p-1 text-white/80 hover:bg-white/10"
          :aria-label="fullscreen.active.value ? t('全画面を終える') : t('全画面で表示')"
          :title="fullscreen.active.value ? t('全画面を終える') : t('全画面で表示')"
          data-testid="cath-explore-fullscreen"
          @click="toggleFullscreen"
        >
          <SvgIcon :path="fullscreen.active.value ? mdiFullscreenExit : mdiFullscreen" :size="16" />
        </button>
        <p
          v-if="copied !== 'idle'"
          class="order-2 basis-full text-right text-[11px] text-sim-200"
          role="status"
          data-testid="cath-explore-copied"
        >
          {{
            copied === 'done'
              ? t('コピーしました')
              : t('コピーできませんでした。アドレス欄の URL を共有してください')
          }}
        </p>
      </div>
      <div :class="fullscreen.active.value ? 'flex min-h-0 flex-1' : 'flex'">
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
                v-show="!showingCarm"
                ref="model3d"
                :focus="focus"
                class="absolute inset-0"
                :doc="view.doc"
                :marking="view.marking"
                :unavailable="sceneState === 'unsupported' || sceneState === 'failed'"
                :angles="shown"
                :zoom="zoom"
                :numbers="toggles.numbers"
                :main-only="toggles.mainOnly"
                :renderer="renderer"
                :hover="hover"
                :paused="showingCarm"
                @built="next => (tree = next)"
              />
              <!-- C アーム: PC は右下に重ねる(押す・回すは下の 3D に通す)。指の端末は切り替えて欄いっぱいに -->
              <div
                v-if="showingCarm"
                class="pointer-events-none absolute inset-0"
                data-testid="cath-explore-carm"
              >
                <CarmView fill :angles="shown" :renderer="renderer" :standalone="false" />
              </div>
              <div
                v-else-if="!coarse && toggles.carm"
                ref="carmInset"
                class="pointer-events-none absolute right-1 bottom-1 aspect-[4/3] w-[40%] overflow-hidden rounded-md shadow-lg ring-1 ring-white/30"
                data-testid="cath-explore-carm"
              >
                <CarmView fill :angles="shown" :renderer="renderer" :standalone="false" />
              </div>
              <RotationHint v-if="coarse && !menu" class="bottom-10" />
              <PatientDirections
                v-if="!showingCarm"
                :angles="shown"
                class="right-1 w-[19%] max-w-20"
                :class="coarse ? 'top-10' : 'top-1'"
              />
              <VesselFocusBar
                v-if="!showingCarm"
                v-model="focus"
                class="absolute bottom-1 left-1 z-10 max-w-[calc(100%-0.5rem)]"
              />
              <!-- 病変・走行の操作(3D の中で完結させる。回す・押すの操作に渡さない) -->
              <div
                v-if="!showingCarm"
                class="absolute top-1 left-1 z-20 flex gap-1 cursor-default"
                @pointerdown.stop
                @pointermove.stop
                @pointerup.stop
                @touchstart.stop
                @touchmove.stop
                @touchend.stop
              >
                <button
                  type="button"
                  :class="paneButton(menu === 'lesion')"
                  :aria-expanded="menu === 'lesion'"
                  data-testid="cath-explore-open-lesions"
                  @click="toggleMenu('lesion')"
                >
                  <SvgIcon :path="mdiMapMarkerPlusOutline" :size="14" />
                  {{ t('病変') }}
                  <span
                    v-if="state.lesions.length"
                    class="font-num rounded-full bg-yellow-300 px-1.5 text-[10px] text-slate-900"
                    >{{ state.lesions.length }}</span
                  >
                </button>
                <button
                  type="button"
                  :class="paneButton(menu === 'course')"
                  :aria-expanded="menu === 'course'"
                  data-testid="cath-explore-open-course"
                  @click="toggleMenu('course')"
                >
                  <SvgIcon :path="mdiShuffleVariant" :size="14" />
                  {{ t('走行') }}
                </button>
              </div>
              <!-- 指の端末: 冠動脈と C アームの切り替え -->
              <div
                v-if="coarse"
                class="absolute top-1 right-1 z-20 flex cursor-default rounded-full bg-slate-900/70 p-0.5 ring-1 ring-white/30 backdrop-blur-sm"
                role="radiogroup"
                :aria-label="t('3D に出すもの')"
                @pointerdown.stop
                @pointermove.stop
                @pointerup.stop
                @touchstart.stop
                @touchmove.stop
                @touchend.stop
              >
                <button
                  v-for="item in ['coronary', 'carm'] as const"
                  :key="item"
                  type="button"
                  role="radio"
                  :aria-checked="pane === item"
                  :class="[
                    'rounded-full px-2.5 py-1 text-xs font-bold transition',
                    pane === item ? 'bg-sim-600 text-white' : 'text-white/80'
                  ]"
                  :data-testid="`cath-explore-pane-${item}`"
                  @click="setPane(item)"
                >
                  {{ item === 'coronary' ? t('冠動脈') : t('C アーム') }}
                </button>
              </div>
              <ExploreLesionMenu
                v-if="menu === 'lesion'"
                class="cursor-default"
                :lesions="state.lesions"
                :present="present"
                @place="placeLesion"
                @remove="removeSegment"
                @clear="clearLesions"
                @close="menu = null"
                @pointerdown.stop
                @pointermove.stop
                @pointerup.stop
                @touchstart.stop
                @touchmove.stop
                @touchend.stop
                @wheel.stop
              />
              <ExploreCourseMenu
                v-else-if="menu === 'course'"
                class="cursor-default"
                :seed="state.seed"
                :choice="state.dominance"
                :dominance="dominance"
                :can-back="previous.length > 0"
                @next="newCourse"
                @back="backCourse"
                @dominance="setDominance"
                @close="menu = null"
                @pointerdown.stop
                @pointermove.stop
                @pointerup.stop
                @touchstart.stop
                @touchmove.stop
                @touchend.stop
                @wheel.stop
              />
            </div>
          </div>
          <!-- 指の端末: ジョイパッドと、その上の「角度」(押すと選択肢をジョイパッドの左に開く) -->
          <div
            v-if="coarse && menu === 'views'"
            class="absolute right-[calc(96px+1rem)] bottom-2 z-20 max-h-[min(30rem,calc(100cqh-1rem))] w-[min(17rem,calc(100%-1rem))] overflow-y-auto overscroll-contain rounded-xl bg-slate-900/95 p-3 shadow-xl ring-1 ring-white/15 backdrop-blur"
            data-testid="cath-explore-menu"
          >
            <ExploreViewMenu
              :best="best"
              :shown="shown"
              :vessel="vessel"
              :columns="2"
              @go="chooseView"
            />
          </div>
          <div
            v-if="coarse"
            class="absolute right-2 bottom-2 z-10 flex flex-col items-center gap-2"
          >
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
        <!-- PC: 画像の右の縦の列(角度。よく使うので常に出す) -->
        <div
          v-if="!coarse"
          class="relative w-40 shrink-0 border-l border-white/10"
          data-testid="cath-explore-side"
        >
          <div class="absolute inset-0 overflow-y-auto p-2">
            <ExploreViewMenu :best="best" :shown="shown" :vessel="vessel" @go="goTo" />
          </div>
        </div>
      </div>
    </div>
    <p class="text-center text-xs text-slate-500 max-sm:px-3">
      {{
        coarse
          ? t(
              '2 本指で回し、ピンチ(3D の上)で近づけます。ジョイパッドでも回せます。角度は右下の「角度」から選びます。'
            )
          : t(
              'マウスのドラッグで回し、ホイール(3D の上)で近づけます。矢印キーとスライダーも使えます。角度は右の列から選びます。'
            )
      }}
      {{
        t(
          '病変と走行は 3D の左上のボタンから変えます。病変は区域と種類を選ぶと置けます(長さ・位置はランダム)。'
        )
      }}
      {{ t('血管か凡例を押すと、その冠動脈を強調します。「全体」で元に戻ります。') }}
      {{ t('3D は透視と同じ向き(検出器の側から見た向き)です。') }}
      {{
        coarse
          ? t('3D の右上で、冠動脈と C アームを切り替えます。')
          : t('3D の右下は患者と C アームです(上の帯の「C アーム」で隠せます)。')
      }}
    </p>
    <AngleSliders
      v-if="!coarse"
      class="max-w-md max-lg:hidden"
      :angles="shown"
      @change="next => Object.assign(angles, next)"
    />
  </section>
</template>
