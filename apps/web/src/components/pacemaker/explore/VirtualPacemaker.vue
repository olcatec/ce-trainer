<script setup lang="ts">
/**
 * バーチャルペースメーカプログラマ(2026-12-19 オーナー決定)。いつものプログラマの画面と、心臓のパネルを並べる。
 * 心臓のパネル・プリセットで変えた項目だけを、走らせたままコアへ送る(patch_heart・patch_lead・program。エンジン 0.11.0)。
 * 刺激が捕捉したかなど、本当に起きていることは波形の下にいつも出す(ゲームでは出さない)。
 * PC は並べ、スマホは「プログラマ / 心臓」を切り替える(シミュレーションは止めない)。点数・記録は無い。状態は URL の #
 *
 * 縦画面(縦長で幅 1024px 未満。2026-12-19 オーナー決定)は専用の形: 上に小さな帯と幅いっぱいの波形(StripScreen)、
 * その下を「設定(プログラマの設定の画面。「プログラム」で送る)/ テスト(閾値テスト・波高テスト。2026-12-21 オーナー決定)/
 * 伝導の流れ(刺激伝導系の絵)/ 心臓の状態」で切り替える。
 * 帯・波形・タブは 1 枚のキャンバスに描き、読み上げ・キーボード用に見えないボタンも置く(2026-12-20 オーナー決定)。
 * 「設定」「心臓の状態」の 1 画面は、上の段の下の空きいっぱいに広げる。
 * 縦画面の全画面は、向きを変えずに帯・波形・タブ・中身を画面いっぱいに出す(2026-12-20 オーナー決定)。
 * プログラマの画面は横向きにしたときだけ作り、隠している方のキャンバスは描かない
 */
import FullscreenBar from '@/components/pacemaker/FullscreenBar.vue'
import PacemakerDomControls from '@/components/pacemaker/PacemakerDomControls.vue'
import PatientDialog from '@/components/pacemaker/PatientDialog.vue'
import ScreenScaleDialog from '@/components/pacemaker/ScreenScaleDialog.vue'
import { statusText } from '@/components/pacemaker/status'
import { useImmersive } from '@/components/pacemaker/useImmersive'
import { useScreenScale } from '@/components/pacemaker/useScreenScale'
import ErrorToast from '@/components/ui/ErrorToast.vue'
import ExploreQuickLink from '@/components/ui/ExploreQuickLink.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import { track } from '@/scripts/analytics'
import { baseScenarioJson } from '@/sim/pacemaker/explore/baseScenario'
import { decodeHash, encodeHash } from '@/sim/pacemaker/explore/hash'
import { baseState, patchCommands, type VirtualState } from '@/sim/pacemaker/explore/heartState'
import {
  presetById,
  presetProgram,
  presetState,
  type Preset
} from '@/sim/pacemaker/explore/presets'
import type { FrameMessage } from '@/sim/pacemaker/protocol'
import type { ScreenActions } from '@/sim/pacemaker/screen/actions'
import { PacemakerScreen } from '@/sim/pacemaker/screen/PacemakerScreen'
import { ParamsScreen } from '@/sim/pacemaker/screen/ParamsScreen'
import { PORTRAIT_PANES, StripScreen, type PortraitPane } from '@/sim/pacemaker/screen/StripScreen'
import { TestScreen } from '@/sim/pacemaker/screen/TestScreen'
import { BASE_PAPER_SPEED, PAPER_SPEEDS, VIRTUAL_SPEEDS } from '@/sim/pacemaker/screen/speeds'
import { SCREEN } from '@/sim/pacemaker/screen/theme'
import { PacemakerSession } from '@/sim/pacemaker/session'
import {
  modeLabel,
  type Command,
  type SettingsChange,
  type SimEvent,
  type View
} from '@/sim/pacemaker/types'
import { mergeOverrides, type DeviceOverrides } from '@/sim/pacemaker/explore/device'
import { mdiFullscreen, mdiShareVariant } from '@mdi/js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import ConductionHeart from './ConductionHeart.vue'
import HeartPanel from './HeartPanel.vue'
import { useShareLink } from './useShareLink'

const t = useT()
const toast = ref<{ show: (text: string) => void } | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const view = shallowRef<View | null>(null)
const paused = ref(false)
/** シミュレーションの速さ(刺激伝導系の絵の時計に使う) */
const speed = ref(1)
/** ペーパースピード(mm/s。縦と横の波形で共通。2026-12-20 オーナー指示) */
const paperSpeed = ref<number>(BASE_PAPER_SPEED)
type ConductionView = { push(tick: number, events: readonly SimEvent[]): void } | null
/** 刺激伝導系の絵(横画面のパネルの上・縦画面の「心臓」) */
const conductionWide = ref<ConductionView>(null)
const conductionTall = ref<ConductionView>(null)

/** 縦画面(縦長で幅 1024px 未満)は専用の形にする */
const _PORTRAIT_QUERY = '(orientation: portrait) and (max-width: 1023px)'
const _portraitMedia = window.matchMedia(_PORTRAIT_QUERY)
const portrait = ref(_portraitMedia.matches)
/** 縦画面で波形の下に出しているもの */
// 最初は「心臓の状態」(プリセットと心臓の値を変えるところ)から始める
const pane = ref<PortraitPane>('panel')
const stripCanvas = ref<HTMLCanvasElement | null>(null)
/** 縦画面の上の段(帯・波形・タブ。ページの上に固定する) */
const portraitTop = ref<HTMLElement | null>(null)
/** 縦画面の上の段の下の空きの高さ(CSS の px)。「設定」「心臓の状態」の 1 画面をこの高さまで広げる */
const lowerHeight = ref(0)
/** 縦画面の「設定」: プログラマの設定の画面を縦に組み直したもの(ParamsScreen) */
const paramsCanvas = ref<HTMLCanvasElement | null>(null)
const paramsAspect = ref('480 / 900')
/** 縦画面の「テスト」: 閾値テスト・波高テストを縦に組み直したもの(TestScreen) */
const testsCanvas = ref<HTMLCanvasElement | null>(null)
const testsAspect = ref('480 / 700')
/** 縦画面の帯に出す心拍の間隔(ms)と、フリーズしているか */
const frozen = ref(false)
/** 一時停止を解いたときに戻す速さ */
let _resumeSpeed = 1
/** 一時停止の間も、見えない速さの選択に戻す速さを出す */
const _resumeSpeedRef = ref(1)
/** 刺激伝導系の絵が不応期・室房伝導の長さに使う */
const conductionContext = computed(() => ({
  aErpMs: state.value.heart.aErpMs,
  vErpMs: state.value.heart.vErpMs,
  vaConductionMs: state.value.heart.vaConductionMs
}))
const patientOpen = ref(false)
/** 画面の実寸(CSS の 1 px の mm)。波形をいつも実寸で描く(2026-12-20 オーナー決定。useScreenScale.ts) */
const scale = useScreenScale(value => {
  _screen?.setScreenScale(value)
  _strip?.setScreenScale(value)
})
const scaleOpen = scale.open
/** いまの心臓と設定を載せたリンクを共有する(2D の帯とページの上。2026-12-20 オーナー決定) */
const link = useShareLink(() => t('バーチャルペースメーカプログラマ'), 'pacemaker_explore')
const shareLink = () => void link.share()
const failed = ref(false)
/** スマホで出している側 */
/** 横画面の右の列のタブ(伝導の流れ / 心臓の状態) */
type SideTab = 'flow' | 'panel'
const SIDE_TABS: { id: SideTab; label: MessageKey }[] = [
  { id: 'flow', label: '伝導の流れ' },
  { id: 'panel', label: '心臓の状態' }
]
const sideTab = ref<SideTab>('panel')
/** 横画面の枠。広ければ右に列を並べ(stageWide)、狭ければ列をプログラマの上に重ねて開く(sideOpen) */
const stage = ref<HTMLElement>()
const stageWide = ref(true)
const sideOpen = ref(false)
const sideHeight = ref(480)
const stageCanvasStyle = ref<{ width: string; height: string }>()
const immersive = useImmersive(_fit)
/** 縦画面の全画面(向きは変えない) */
const portraitImmersive = useImmersive(_fit, { landscape: false })
const status = computed(() => statusText(view.value, t))
const enterButton = ref<HTMLButtonElement | null>(null)
const exitButton = ref<{ focus: () => void } | null>(null)

const _initial = decodeHash(location.hash)
const preset = shallowRef<Preset | undefined>(_initial.preset)
const state = ref<VirtualState>(_initial.state)
/** プリセットから変えた機器の設定(URL に載せる。device.ts) */
const device = ref<DeviceOverrides>(_initial.device)

let _session: PacemakerSession | null = null
let _screen: PacemakerScreen | null = null
let _strip: StripScreen | null = null
let _params: ParamsScreen | null = null
let _paramsCreating: Promise<void> | null = null
/** 「設定」へ最後に渡した機器の値(同じなら描き直さない) */
let _paramsKey = ''
let _tests: TestScreen | null = null
let _testsCreating: Promise<void> | null = null
/** 作っている途中の画面(2 度作らない) */
let _creating: Promise<void> | null = null
let _channels = 0
let _queued: FrameMessage[] = []
let _testStart: Promise<boolean> | null = null
let _ready = false
/** コアに当て終えた心臓の状態と、機器の設定を変えたプリセット(次に変えるときの差分のもと) */
let _applied: VirtualState = baseState()
/** コマンドは順に送る(前の変更が当たってから次を送る) */
let _chain: Promise<unknown> = Promise.resolve()
let _debounce: ReturnType<typeof setTimeout> | null = null

const _clone = (value: VirtualState): VirtualState =>
  JSON.parse(JSON.stringify(value)) as VirtualState

/** プリセットが変えた機器の設定の説明(パネルに出す) */
const deviceNote = computed(() => {
  const change = preset.value?.device
  if (!change) return ''
  const parts = Object.entries(change).map(([key, raw]) => {
    const value = Number(raw)
    switch (key) {
      case 'mode':
        return t('モード {mode}', { mode: String(raw) })
      case 'mode_switch':
        return raw ? t('モードスイッチ オン') : t('モードスイッチ オフ')
      case 'lower_rate_bpm':
        return t('下限レート {value} /分', { value })
      case 'upper_rate_bpm':
        return t('上限レート {value} /分', { value })
      case 'av_delay_ms':
        return t('AV ディレイ {value} ms', { value })
      case 'pv_delay_ms':
        return t('PV ディレイ {value} ms', { value })
      case 'pvarp_ms':
        return t('PVARP {value} ms', { value })
      case 'a_sensitivity_uv':
        return t('心房の感度 {value} mV', { value: value / 1000 })
      case 'v_sensitivity_uv':
        return t('心室の感度 {value} mV', { value: value / 1000 })
      case 'a_amplitude_cv':
        return t('心房の出力 {value} V', { value: value / 100 })
      case 'pvc_response':
        return raw ? t('PVC 応答 オン') : t('PVC 応答 オフ')
      case 'pmt_intervention':
        return raw ? t('PMT の停止 オン') : t('PMT の停止 オフ')
      default:
        return `${key} ${String(raw)}`
    }
  })
  return t('この現象のため、機器の設定も変えました: {items}', { items: parts.join('・') })
})

async function _send(command: Command): Promise<boolean> {
  if (!_session) return false
  try {
    await _session.send(command)
    return true
  } catch (error) {
    toast.value?.show(error instanceof Error ? error.message : String(error))
    return false
  }
}

/** 順に送る。stopTests なら、先に閾値テスト・波高テストを止める(テスト中は機器の設定を変えられない) */
function _enqueue(commands: Command[], stopTests = false): void {
  if (commands.length === 0) return
  _chain = _chain.then(async () => {
    if (stopTests) await _stopTests()
    for (const command of commands) await _send(command)
  })
}

/** 閾値テスト・波高テストを止める。始めている途中なら、始まるのを待ってから */
async function _stopTests(): Promise<void> {
  const started = _testStart
  _testStart = null
  if (started) await started
  if (view.value?.test) await _send({ type: 'stop_threshold_test' })
  if (view.value?.sensing) await _send({ type: 'stop_sensing_test' })
}

/** プリセットと心臓の状態を、まとめてコアへ当てる(機器の設定はもと + プリセット + 利用者が変えた項目にする) */
function _applyTarget(
  next: Preset | undefined,
  target: VirtualState,
  activity: number | null,
  overrides: DeviceOverrides = {}
): void {
  // 活動は心臓より先に当てる(洞の周期を決め直すときに、新しい活動を使う)
  const commands: Command[] = [{ type: 'program', ...presetProgram(next), ...overrides }]
  if (activity !== null) commands.push({ type: 'set_activity', level: activity })
  commands.push(...patchCommands(_applied, target))
  _applied = _clone(target)
  _enqueue(commands, true)
}

/** 機器の設定を変える(縦画面の「設定」・プログラマの「設定を変える」)。送れたら URL に載せる */
async function _program(change: SettingsChange): Promise<void> {
  if (!(await _send({ type: 'program', ...change }))) return
  device.value = mergeOverrides(preset.value, device.value, change)
  _writeHash()
}

function selectPreset(id: string): void {
  const next = presetById(id)
  if (!next) return
  if (_debounce) clearTimeout(_debounce)
  preset.value = next
  state.value = presetState(next)
  device.value = {}
  if (_ready) _applyTarget(next, state.value, next.activity ?? 0)
  _writeHash()
  track('explore_preset', { sim: 'pacemaker', preset: id })
}

function setActivity(level: number): void {
  void _send({ type: 'set_activity', level })
}

// パネルで値を動かしている間はまとめ、止まったら変わった項目だけを送る
watch(
  state,
  () => {
    if (_debounce) clearTimeout(_debounce)
    _debounce = setTimeout(() => {
      _debounce = null
      // 準備の前に動かした値も URL に載せる(コアへは _onReady でまとめて当てる)
      _writeHash()
      if (!_ready) return
      const commands = patchCommands(_applied, state.value)
      _applied = _clone(state.value)
      _enqueue(commands)
    }, 200)
  },
  { deep: true }
)

function _writeHash(): void {
  history.replaceState(history.state, '', `#${encodeHash(preset.value, state.value, device.value)}`)
}

/** 共有のリンクを開き直したとき・戻ったとき */
function _onHashChange(): void {
  const next = decodeHash(location.hash)
  const same =
    encodeHash(next.preset, next.state, next.device) ===
    encodeHash(preset.value, state.value, device.value)
  if (same) return
  if (_debounce) clearTimeout(_debounce)
  preset.value = next.preset
  state.value = next.state
  device.value = next.device
  if (_ready) _applyTarget(next.preset, next.state, next.preset?.activity ?? 0, next.device)
}

const actions: ScreenActions = {
  program: change => void _program(change),
  startTest: params => {
    _testStart = _send({ type: 'start_threshold_test', ...params })
  },
  stopTest: () => {
    const started = _testStart
    _testStart = null
    void started?.then(ok => (ok ? _send({ type: 'stop_threshold_test' }) : false))
  },
  report: (chamber, amplitudeCv) =>
    void _send({ type: 'report_threshold', chamber, amplitude_cv: amplitudeCv }),
  startSensing: params => void _send({ type: 'start_sensing_test', ...params }),
  stopSensing: () => void _send({ type: 'stop_sensing_test' }),
  reportRhythm: rhythm => void _send({ type: 'report_rhythm', ...rhythm }),
  setActivity,
  setSpeed: value => {
    speed.value = value
    paused.value = value === 0
    if (value > 0) _resumeSpeed = _resumeSpeedRef.value = value
    _session?.setSpeed(value)
    _strip?.syncSpeed(value)
  },
  setPaperSpeed: value => setPaperSpeed(value),
  openScreenScale: () => (scaleOpen.value = true),
  share: shareLink,
  openPatient: () => (patientOpen.value = true),
  // エピソードの記録は無い(もとのシナリオは空)
  recordEpisode: () => Promise.reject(new Error('no episodes'))
  // ホームに「チェックを終える」・「心臓を初めに戻す」は置かない(2026-12-21 オーナー指示。心臓は心臓の状態のパネルの「初めに戻す」で戻す)
}

/** 縦画面の帯の速さ・一時停止(プログラマの帯のボタンにも映す) */
function setSpeed(value: number): void {
  actions.setSpeed(value)
  _screen?.syncSpeed(value)
}

function togglePause(): void {
  setSpeed(paused.value ? _resumeSpeed : 0)
}

/** ペーパースピードを、縦と横の両方の波形に当てる */
function setPaperSpeed(value: number): void {
  paperSpeed.value = value
  _screen?.setPaperSpeed(value)
  _strip?.setPaperSpeed(value)
}

function toggleFreeze(): void {
  if (_strip) frozen.value = _strip.toggleFreeze()
}

/** 縦画面の上の絵(帯・タブ)で押したとき */
const _stripActions = {
  setSpeed,
  togglePause,
  toggleFreeze,
  openPatient: () => (patientOpen.value = true),
  toggleFullscreen: () => togglePortraitFullscreen(),
  setPaperSpeed,
  openScreenScale: () => (scaleOpen.value = true),
  share: shareLink,
  selectPane: (next: PortraitPane) => (pane.value = next)
}

function _fail(message: string): void {
  _cleanup()
  failed.value = true
  toast.value?.show(message)
}

function _cleanup(): void {
  _screen?.destroy()
  _screen = null
  _strip?.destroy()
  _strip = null
  _params?.destroy()
  _params = null
  _paramsCreating = null
  _paramsKey = ''
  _tests?.destroy()
  _tests = null
  _testsCreating = null
  _session?.dispose()
  _session = null
  _queued = []
  _ready = false
  _creating = null
}

async function _onReady(initial: View, channels: number): Promise<void> {
  view.value = initial
  _channels = channels
  await _ensureScreen()
  _ready = true
  _applied = baseState()
  _applyTarget(preset.value, state.value, preset.value?.activity ?? 0, device.value)
  await _ensureParams()
  await _ensureTests()
}

/**
 * いまの向きの画面が無ければ作る。作った後は、隠している方を止める。
 * 作っている間に向きが何度変わっても、同じ画面を 2 度作らない(待った後に、もう一度確かめる)
 */
async function _ensureScreen(): Promise<void> {
  while (_creating) await _creating.catch(() => undefined)
  const initial = view.value
  const session = _session
  if (!initial || !session) return
  // 作っている間に止めた(失敗した)ら、できた画面はすぐ片付ける
  const stale = () => _session !== session
  let creating: Promise<void> | null = null
  if (portrait.value && !_strip && stripCanvas.value) {
    creating = StripScreen.create(stripCanvas.value, initial, _channels, t, _stripActions).then(
      strip => {
        if (stale()) return strip.destroy()
        _strip = strip
        strip.setPane(pane.value)
        strip.syncSpeed(paused.value ? 0 : speed.value)
        strip.setFullscreen(portraitImmersive.active.value)
        strip.setScreenScale(scale.mmPerCssPx.value)
        strip.setPaperSpeed(paperSpeed.value)
      }
    )
  } else if (!portrait.value && !_screen && canvas.value) {
    creating = PacemakerScreen.create(canvas.value, initial, _channels, t, actions, null, {
      virtual: true
    }).then(screen => {
      if (stale()) return screen.destroy()
      _screen = screen
      screen.showTruth(t)
      // 問い合わせの手間を省き、開いたらすぐ波形とホームを出す
      screen.interrogate()
      screen.syncSpeed(paused.value ? 0 : speed.value)
      screen.setScreenScale(scale.mmPerCssPx.value)
      screen.setPaperSpeed(paperSpeed.value)
    })
  }
  if (creating) {
    _creating = creating
    try {
      await creating
    } finally {
      if (_creating === creating) _creating = null
    }
    if (stale()) return
    for (const frame of _queued) _push(frame)
    _queued = []
  }
  _screen?.setActive(!portrait.value)
  _strip?.setActive(portrait.value)
  _fit()
}

function _push(frame: FrameMessage): void {
  _screen?.pushFrame(frame)
  _strip?.pushFrame(frame)
}

const _paramsShown = () => portrait.value && pane.value === 'device'

/** 縦画面の「設定」を、初めて開いたときに作る。作った後は、見えている間だけ描く */
async function _ensureParams(): Promise<void> {
  if (_paramsCreating) await _paramsCreating.catch(() => undefined)
  const session = _session
  if (!_paramsShown() || _params || !view.value || !session || !paramsCanvas.value) {
    _params?.setActive(_paramsShown())
    _syncParams(true)
    return
  }
  const creating = ParamsScreen.create(
    paramsCanvas.value,
    view.value,
    t,
    // 「設定」にはテストを止める操作が無いので、「テスト」や横で始めたテストを止めてから送る(コアはテスト中の変更を断る)
    {
      program: change =>
        void _stopTests()
          .then(() => _program(change))
          .catch((error: unknown) => toast.value?.show(String(error)))
    },
    size => (paramsAspect.value = `${size.width} / ${size.height}`)
  ).then(screen => {
    if (_session !== session) return screen.destroy()
    _params = screen
  })
  _paramsCreating = creating
  try {
    await creating
  } finally {
    if (_paramsCreating === creating) _paramsCreating = null
  }
  // 待っている間に代入されている(TypeScript は上の return で null と決めてしまうので、型を戻す)
  const created = _params as ParamsScreen | null
  created?.setActive(_paramsShown())
  _syncParams(true)
  _fit()
}

const _testsShown = () => portrait.value && pane.value === 'tests'

/** 縦画面の「テスト」を、初めて開いたときに作る。作った後は、見えている間だけ描く */
async function _ensureTests(): Promise<void> {
  if (_testsCreating) await _testsCreating.catch(() => undefined)
  const session = _session
  if (!_testsShown() || _tests || !view.value || !session || !testsCanvas.value) {
    _tests?.setActive(_testsShown())
    if (_testsShown() && view.value) _tests?.update(view.value)
    return
  }
  const creating = TestScreen.create(
    testsCanvas.value,
    view.value,
    t,
    actions,
    size => (testsAspect.value = `${size.width} / ${size.height}`),
    // 一覧と 1 画面を切り替えたら、中身の頭(固定の段のすぐ下)より下にいれば、そこまで戻す
    () =>
      void nextTick(() =>
        requestAnimationFrame(() => _scrollTo(Math.min(_scrollTop(), _paneStart())))
      )
  ).then(screen => {
    if (_session !== session) return screen.destroy()
    _tests = screen
  })
  _testsCreating = creating
  try {
    await creating
  } finally {
    if (_testsCreating === creating) _testsCreating = null
  }
  // 待っている間に代入されている(TypeScript は上の return で null と決めてしまうので、型を戻す)
  const created = _tests as TestScreen | null
  created?.setActive(_testsShown())
  _fit()
}

/** 機器の値・状態が変わったときだけ「設定」を描き直す */
function _syncParams(force = false): void {
  const current = view.value
  if (!_params || !current || !_paramsShown()) return
  const { mode_switched, av_extended, atrial_priority } = current.output
  const key = JSON.stringify([current.permanent, mode_switched, av_extended, atrial_priority])
  if (!force && key === _paramsKey) return
  _paramsKey = key
  _params.update(current)
}

function _start(): void {
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0]?.toString() ?? '1'
  _session = new PacemakerSession(baseScenarioJson(), seed, {
    onReady: (initial, channels) => {
      _onReady(initial, channels).catch((error: unknown) => _fail(String(error)))
    },
    onFrame: frame => {
      view.value = frame.view
      conductionWide.value?.push(frame.tick, frame.events)
      conductionTall.value?.push(frame.tick, frame.events)
      if (_screen || _strip) _push(frame)
      else _queued.push(frame)
      _syncParams()
      if (_testsShown()) _tests?.update(frame.view)
    },
    onView: next => {
      view.value = next
      _screen?.setView(next)
      _strip?.setView(next)
      _syncParams()
      if (_testsShown()) _tests?.update(next)
    },
    onError: _fail
  })
  track('sim_start', { sim: 'pacemaker', mode: 'explore', preset: preset.value?.id ?? '' })
}

/** 表示の幅に合わせて描く細かさを変える(全画面の出入り・窓の大きさ・タブの切り替え) */
/** 列を右に並べる幅(これより狭ければ、列はプログラマの上に重ねて開く) */
const _STAGE_WIDE_MIN = 1200
/** 右の列の幅(22rem)と、キャンバスとの間 */
const _SIDE_PX = 352
const _STAGE_GAP = 8
/** 全画面の上の「全画面を終える」の段と、下の余白 */
const _EXIT_BAR = 28 + 8

/** 横画面の枠: キャンバスの大きさと、右の列を並べるか重ねるかを決める */
function _layoutStage(): void {
  const el = stage.value
  if (!el || portrait.value) return
  const full = immersive.active.value
  const width = full ? window.innerWidth - 16 : el.clientWidth - 16
  if (width <= 0) return
  const wide = width >= _STAGE_WIDE_MIN
  stageWide.value = wide
  const aspect = SCREEN.height / SCREEN.width
  if (full) {
    const height = window.innerHeight - _EXIT_BAR
    const room = wide ? width - _SIDE_PX - _STAGE_GAP : width
    const canvasWidth = Math.floor(Math.min(room, height / aspect))
    const canvasHeight = Math.floor(canvasWidth * aspect)
    stageCanvasStyle.value = { width: `${canvasWidth}px`, height: `${canvasHeight}px` }
    sideHeight.value = wide ? height : canvasHeight
  } else if (wide) {
    const canvasWidth = width - _SIDE_PX - _STAGE_GAP
    const canvasHeight = Math.floor(canvasWidth * aspect)
    stageCanvasStyle.value = { width: `${canvasWidth}px`, height: `${canvasHeight}px` }
    sideHeight.value = canvasHeight
  } else {
    stageCanvasStyle.value = undefined
    sideHeight.value = Math.floor(width * aspect)
  }
}

function _fit(): void {
  _layoutStage()
  void nextTick(() =>
    requestAnimationFrame(() => {
      scale.refresh()
      _measureLower()
      if (canvas.value && canvas.value.clientWidth > 0)
        _screen?.fitTo(canvas.value.clientWidth, false)
      if (stripCanvas.value && stripCanvas.value.clientWidth > 0)
        _strip?.fitTo(stripCanvas.value.clientWidth)
      if (paramsCanvas.value && paramsCanvas.value.clientWidth > 0)
        _params?.fitTo(paramsCanvas.value.clientWidth, lowerHeight.value)
      if (testsCanvas.value && testsCanvas.value.clientWidth > 0)
        _tests?.fitTo(testsCanvas.value.clientWidth, lowerHeight.value)
    })
  )
}

/**
 * 縦画面の上の段の下の空き = 窓の高さ − 上の段が固定される位置 − 上の段の高さ − 下の余白。
 * ページを送って上の段が固定された後の形で測る(ページの頭では、上の段の上に見出しがある)
 */
function _measureLower(): void {
  const top = portraitTop.value
  if (!portrait.value || !top || top.offsetHeight === 0) return
  // サイトのヘッダー(3.5rem)の下に固定する。全画面ではいちばん上
  // 全画面では余白を置かない(いちばん上に固定し、下の余白も無い)
  const full = portraitImmersive.active.value
  const stuckAt = full ? 0 : 56
  lowerHeight.value = Math.max(
    240,
    window.innerHeight - stuckAt - top.offsetHeight - (full ? 0 : 16)
  )
}

watch(sideTab, () => _fit())
watch([portrait, pane], () => {
  void nextTick(() => _ensureParams().catch((error: unknown) => _fail(String(error))))
  void nextTick(() => _ensureTests().catch((error: unknown) => _fail(String(error))))
})
// 「テスト」を離れたら、走っているテストを止める(縦画面のほかのタブには止める操作が無い)
watch([portrait, pane], ([nowPortrait, next], [wasPortrait, previous]) => {
  if (wasPortrait && previous === 'tests' && !(nowPortrait && next === 'tests')) void _stopTests()
})
watch(portrait, value => {
  // 向きを変えたら、その向きの全画面をやめる(縦と横で広げる物が違う)
  if (value && immersive.active.value) void immersive.exit()
  if (!value && portraitImmersive.active.value) void portraitImmersive.exit()
  void nextTick(() => _ensureScreen().catch((error: unknown) => _fail(String(error))))
})
function _onPortraitChange(event: MediaQueryListEvent): void {
  portrait.value = event.matches
}
watch(immersive.active, active => {
  void nextTick(() => (active ? exitButton.value : enterButton.value)?.focus())
})
watch(portraitImmersive.active, active => {
  _strip?.setFullscreen(active)
  _fit()
})
watch(pane, value => _strip?.setPane(value))

/**
 * 縦画面のタブごとのスクロールの位置。タブを替える前の位置を覚え、戻ったときに戻す。
 * スクロールするのは、ふだんはページ(window)、縦の全画面では重ねた層
 */
const portraitRoot = ref<HTMLElement>()
const portraitLower = ref<HTMLElement>()
const _paneScroll: Partial<Record<PortraitPane, number>> = {}
function _scrollTop(): number {
  return portraitImmersive.active.value ? (portraitRoot.value?.scrollTop ?? 0) : window.scrollY
}
function _scrollTo(top: number): void {
  if (portraitImmersive.active.value) portraitRoot.value?.scrollTo({ top })
  else window.scrollTo({ top })
}
/**
 * 中身の始まり(固定の段のすぐ下)のスクロールの位置。上へ戻すときに使うので、スマホで下へ送って隠れたヘッダーも、
 * 戻すと出てくる高さで測る(隠れたままの高さで測ると、中身の頭がヘッダーの分だけ固定の段に隠れる)
 */
function _paneStart(): number {
  const lower = portraitLower.value
  const top = portraitTop.value
  if (!lower || !top) return 0
  const header = document.querySelector<HTMLElement>('[data-site-header]')
  const stuckAt = portraitImmersive.active.value ? 0 : (header?.offsetHeight ?? 0)
  return Math.max(0, _scrollTop() + lower.getBoundingClientRect().top - stuckAt - top.offsetHeight)
}
watch(pane, (next, previous) => {
  if (!portrait.value) return
  // 前のタブの中身が残っているうちに覚える(watch は描き替えの前に走る)
  _paneScroll[previous] = _scrollTop()
  void nextTick(() =>
    requestAnimationFrame(() => {
      _scrollTo(_paneScroll[next] ?? Math.min(_scrollTop(), _paneStart()))
    })
  )
})
// 全画面の出入りでスクロールする物(ページ / 重ねた層)が替わるので、覚えた位置は捨てる
watch(portraitImmersive.active, () => {
  for (const key of Object.keys(_paneScroll) as PortraitPane[]) delete _paneScroll[key]
})
function togglePortraitFullscreen(): void {
  if (portraitImmersive.active.value) void portraitImmersive.exit()
  else void portraitImmersive.enter()
}

let _resize: ResizeObserver | null = null
onMounted(() => {
  _writeHash()
  _start()
  window.addEventListener('hashchange', _onHashChange)
  _portraitMedia.addEventListener('change', _onPortraitChange)
  _resize = new ResizeObserver(() => _fit())
  if (canvas.value) _resize.observe(canvas.value)
  if (stage.value) _resize.observe(stage.value)
  if (stripCanvas.value) _resize.observe(stripCanvas.value)
  if (paramsCanvas.value) _resize.observe(paramsCanvas.value)
  if (testsCanvas.value) _resize.observe(testsCanvas.value)
  if (portraitTop.value) _resize.observe(portraitTop.value)
  window.addEventListener('resize', _fit)
})

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', _onHashChange)
  _portraitMedia.removeEventListener('change', _onPortraitChange)
  _resize?.disconnect()
  window.removeEventListener('resize', _fit)
  if (_debounce) clearTimeout(_debounce)
  _cleanup()
})

const _PANE_LABELS: Record<PortraitPane, MessageKey> = {
  device: '設定',
  tests: 'テスト',
  heart: '伝導の流れ',
  panel: '心臓の状態'
}
const PANES = PORTRAIT_PANES.map(id => ({ id, label: _PANE_LABELS[id] }))
const ACTIVITY_LABELS: MessageKey[] = ['安静', '歩行', '速歩']
/** 縦画面の帯: いまのモードとレート・心拍(マーカーの間隔から) */
const modeText = computed(() => {
  const output = view.value?.output
  if (!output) return '—'
  const switched = output.mode_switched ? ' ⇄' : ''
  return `${modeLabel(output.mode, output.rate_response)}${switched}  ${t('{value} /分', { value: output.rate_bpm })}`
})
/** 縦画面の読み上げ: モード・速さ(心拍は拍ごとに変わり読み上げが鳴りやまないので入れない) */
const portraitStatus = computed(() =>
  [
    modeText.value,
    paused.value ? t('一時停止') : `×${speed.value}`,
    `${paperSpeed.value} mm/s`
  ].join('  ')
)
const stripAspect = computed(() => {
  const size = StripScreen.sizeFor(view.value?.has_a_lead ?? true)
  return `${size.width} / ${size.height}`
})
const barButton = 'rounded-md bg-slate-800 px-2 py-1 text-xs text-white hover:bg-slate-700'
const barActive = 'ring-2 ring-amber-400'

const tabClass = (active: boolean) =>
  [
    'flex-1 rounded-lg px-3 py-1.5 text-sm',
    active ? 'bg-sim-700 font-bold text-white' : 'text-slate-700 hover:bg-slate-100'
  ].join(' ')
</script>

<template>
  <div data-testid="vpm-root">
    <p v-if="failed" class="rounded-xl bg-rose-50 px-4 py-3 text-rose-900" role="alert">
      {{ t('シミュレーションを始められませんでした。ページを読み込み直してください。') }}
    </p>

    <!-- 縦画面: 帯・幅いっぱいの波形・「設定 / 心臓 / 心臓の状態」のタブを 1 枚のキャンバスに描き、その下に中身を出す。
         全画面では、ページの上に重ねた層の中でスクロールする -->
    <div
      v-show="portrait"
      ref="portraitRoot"
      :class="
        portraitImmersive.active.value
          ? 'fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-ink-950'
          : ''
      "
      data-testid="vpm-portrait"
    >
      <div
        ref="portraitTop"
        :class="[
          'sticky z-20',
          portraitImmersive.active.value
            ? 'top-0 bg-ink-950'
            : 'top-(--header-offset,3.5rem) -mx-2 bg-white/95 px-2 pt-1 pb-1 backdrop-blur transition-[top] duration-200 motion-reduce:transition-none sm:-mx-4 sm:px-4'
        ]"
      >
        <div
          class="flex items-center justify-end gap-2 px-1 py-1 text-xs font-bold"
          :class="portraitImmersive.active.value ? 'text-slate-200' : 'text-slate-700'"
        >
          {{ t('ペースメーカクイック判定') }}
          <ExploreQuickLink sim="pacemaker" placement="toolbar" class="h-8" />
        </div>
        <!-- 読み上げ・キーボード用(キャンバスの帯とタブと同じ操作。Tab で入ると見える) -->
        <div
          class="sr-only mb-1 flex flex-wrap gap-1 focus-within:not-sr-only"
          data-testid="vpm-bar"
        >
          <button
            type="button"
            :class="barButton"
            data-testid="vpm-patient"
            @click="patientOpen = true"
          >
            {{ t('患者: {level}', { level: t(ACTIVITY_LABELS[view?.activity ?? 0] ?? '安静') }) }}
          </button>
          <select
            :value="speed || _resumeSpeedRef"
            :class="barButton"
            :aria-label="t('速さ')"
            data-testid="vpm-speed"
            @change="setSpeed(Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="item in VIRTUAL_SPEEDS" :key="item.value" :value="item.value">
              {{ item.label }}
            </option>
          </select>
          <select
            :value="paperSpeed"
            :class="barButton"
            :aria-label="t('ペーパースピード')"
            data-testid="vpm-paper-speed"
            @change="setPaperSpeed(Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="item in PAPER_SPEEDS" :key="item.value" :value="item.value">
              {{ item.label }}
            </option>
          </select>
          <button
            type="button"
            :class="barButton"
            data-testid="vpm-scale-open"
            @click="scaleOpen = true"
          >
            {{ t('縮尺を合わせる') }}
          </button>
          <button type="button" :class="barButton" data-testid="vpm-share" @click="shareLink">
            {{ t('共有') }}
          </button>
          <button
            type="button"
            :class="[barButton, paused ? barActive : '']"
            :aria-pressed="paused"
            data-testid="vpm-pause"
            @click="togglePause"
          >
            {{ paused ? t('再開') : t('一時停止') }}
          </button>
          <button
            type="button"
            :class="[barButton, frozen ? barActive : '']"
            :aria-pressed="frozen"
            data-testid="vpm-freeze"
            @click="toggleFreeze"
          >
            {{ frozen ? t('フリーズ解除') : t('フリーズ') }}
          </button>
          <button
            type="button"
            :class="barButton"
            data-testid="vpm-portrait-fullscreen"
            @click="togglePortraitFullscreen"
          >
            {{ portraitImmersive.active.value ? t('全画面を終える') : t('全画面で表示') }}
          </button>
          <div class="flex gap-1" role="tablist">
            <button
              v-for="item in PANES"
              :key="item.id"
              type="button"
              role="tab"
              :aria-selected="pane === item.id"
              :class="[barButton, pane === item.id ? barActive : '']"
              :data-testid="`vpm-pane-${item.id}`"
              @click="pane = item.id"
            >
              {{ t(item.label) }}
            </button>
          </div>
        </div>
        <p class="sr-only" aria-live="polite" data-testid="vpm-rate">{{ portraitStatus }}</p>
        <div
          :class="[
            'relative overflow-hidden bg-ink-950',
            portraitImmersive.active.value ? '' : 'rounded-lg'
          ]"
        >
          <canvas
            ref="stripCanvas"
            class="block w-full touch-none"
            :style="{ aspectRatio: stripAspect }"
            data-testid="vpm-strip-canvas"
          />
          <PatientDialog
            v-if="patientOpen && portrait"
            :level="view?.activity ?? 0"
            @select="level => setActivity(level)"
            @close="patientOpen = false"
          />
        </div>
      </div>
      <div
        ref="portraitLower"
        :class="
          portraitImmersive.active.value
            ? pane === 'device' || pane === 'tests'
              ? ''
              : 'min-h-full bg-white px-3 py-2'
            : 'pt-2'
        "
      >
        <!-- 「設定」のキャンバスは一度作ったら残す(まだ送っていない変更と、開いている分類を、タブを替えても残す) -->
        <div v-show="pane === 'device'" data-testid="vpm-device">
          <canvas
            ref="paramsCanvas"
            :class="['block w-full', portraitImmersive.active.value ? '' : 'rounded-lg']"
            :style="{ aspectRatio: paramsAspect }"
            data-testid="vpm-params-canvas"
          />
          <p
            :class="[
              'mt-2 text-xs',
              portraitImmersive.active.value ? 'px-3 pb-3 text-slate-400' : 'text-slate-500'
            ]"
          >
            {{ t('値を変えて「プログラム」で機器に送ります。') }}
          </p>
        </div>
        <!-- 「テスト」のキャンバスも一度作ったら残す(テストの条件と、開いている画面を、タブを替えても残す) -->
        <div v-show="pane === 'tests'" data-testid="vpm-tests">
          <canvas
            ref="testsCanvas"
            :class="['block w-full', portraitImmersive.active.value ? '' : 'rounded-lg']"
            :style="{ aspectRatio: testsAspect }"
            data-testid="vpm-tests-canvas"
          />
        </div>
        <ConductionHeart
          v-if="portrait && pane === 'heart'"
          ref="conductionTall"
          tall
          :speed="speed"
          :context="conductionContext"
        />
        <HeartPanel
          v-else-if="portrait && pane === 'panel'"
          v-model:state="state"
          :preset="preset"
          :device-note="deviceNote"
          :has-a-lead="view?.has_a_lead ?? true"
          :fill-height="lowerHeight"
          @preset="selectPreset"
        />
      </div>
    </div>

    <!-- 横画面(PC・タブレットの横・スマホの横): 1 つの暗い枠に、プログラマと「伝導の流れ / 心臓の状態」の列をまとめる。
         全画面では、この枠ごと画面いっぱいに広げる。広いときは右に列を並べ、狭いときは列をプログラマの上に重ねて開く -->
    <div v-show="!portrait" data-testid="vpm-landscape">
      <div v-if="!immersive.active.value" class="mb-2 flex items-center justify-end gap-2">
        <ExploreQuickLink sim="pacemaker" placement="toolbar" class="h-9" />
        <button
          ref="enterButton"
          type="button"
          class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          data-testid="vpm-fullscreen"
          @click="immersive.enter()"
        >
          <SvgIcon :path="mdiFullscreen" :size="20" />
          {{ t('全画面で表示') }}
        </button>
      </div>
      <div
        ref="stage"
        :class="[
          'bg-ink-950',
          immersive.active.value
            ? 'fixed inset-0 z-50 flex flex-col overflow-hidden'
            : 'relative rounded-xl p-2'
        ]"
        data-testid="vpm-stage"
      >
        <FullscreenBar
          v-if="immersive.active.value"
          ref="exitButton"
          class="self-end"
          no-finish
          @exit="immersive.exit()"
        >
          <ExploreQuickLink sim="pacemaker" placement="toolbar" class="h-6" />
        </FullscreenBar>
        <div
          :class="[
            'relative flex gap-2',
            immersive.active.value
              ? 'min-h-0 flex-1 items-center justify-center px-2 pb-2'
              : 'items-start'
          ]"
          data-testid="vpm-programmer"
        >
          <div :class="['relative', stageWide || immersive.active.value ? 'shrink-0' : 'w-full']">
            <canvas
              ref="canvas"
              :class="[
                'block touch-none rounded-lg',
                stageCanvasStyle ? '' : 'aspect-[1280/760] w-full'
              ]"
              :style="stageCanvasStyle"
              data-testid="vpm-canvas"
            />
            <PatientDialog
              v-if="patientOpen && !portrait"
              :level="view?.activity ?? 0"
              @select="level => setActivity(level)"
              @close="patientOpen = false"
            />
          </div>
          <!-- 狭いときに列を開くボタン(列を閉じている間だけ) -->
          <button
            v-if="!stageWide && !sideOpen"
            type="button"
            class="absolute top-1/2 right-0 z-10 -translate-y-1/2 rounded-l-lg bg-sim-700 px-1.5 py-3 text-xs font-bold text-white shadow-lg [writing-mode:vertical-rl]"
            :aria-label="t('心臓の状態を開く')"
            data-testid="vpm-side-open"
            @click="sideOpen = true"
          >
            {{ t('心臓') }}
          </button>
          <aside
            v-show="stageWide || sideOpen"
            :class="[
              'flex flex-col overflow-hidden rounded-lg bg-white',
              stageWide
                ? 'w-[22rem] shrink-0'
                : 'absolute top-0 right-0 z-20 w-[min(22rem,92%)] shadow-2xl'
            ]"
            :style="{ height: `${sideHeight}px` }"
            data-testid="vpm-panel"
          >
            <div class="flex shrink-0 gap-1 border-b border-slate-200 p-1.5" role="tablist">
              <button
                v-for="item in SIDE_TABS"
                :key="item.id"
                type="button"
                role="tab"
                :aria-selected="sideTab === item.id"
                :class="['flex-1', tabClass(sideTab === item.id)]"
                :data-testid="`vpm-side-${item.id}`"
                @click="sideTab = item.id"
              >
                {{ t(item.label) }}
              </button>
              <button
                v-if="!stageWide"
                type="button"
                class="shrink-0 rounded-lg px-2 text-lg leading-none text-slate-500 hover:bg-slate-100"
                :aria-label="t('閉じる')"
                data-testid="vpm-side-close"
                @click="sideOpen = false"
              >
                ×
              </button>
            </div>
            <div class="min-h-0 flex-1 overflow-y-auto p-3">
              <ConductionHeart
                v-if="!portrait && sideTab === 'flow'"
                ref="conductionWide"
                :speed="speed"
                :context="conductionContext"
                :max-height="Math.max(160, sideHeight - 110)"
              />
              <HeartPanel
                v-else-if="!portrait"
                v-model:state="state"
                :preset="preset"
                :device-note="deviceNote"
                :has-a-lead="view?.has_a_lead ?? true"
                @preset="selectPreset"
              />
            </div>
          </aside>
        </div>
      </div>
      <p class="sr-only" aria-live="polite">{{ status }}</p>
      <PacemakerDomControls
        :class="
          immersive.active.value
            ? 'fixed bottom-2 left-2 z-[55] max-w-[90vw] bg-white p-2 text-sm'
            : ''
        "
        :screen="() => _screen"
        :actions="actions"
        :view="view"
        :paused="paused"
        :paper-speed="paperSpeed"
        params-label="設定変更"
      />
    </div>
    <!-- ページの上(見出しの右)の共有のボタン。見出しは Astro のページにある -->
    <Teleport to="#vpm-share-top">
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        data-testid="vpm-share-top"
        @click="shareLink"
      >
        <SvgIcon :path="mdiShareVariant" :size="18" />
        {{ t('共有') }}
      </button>
    </Teleport>
    <div
      class="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex justify-center px-4"
      aria-live="polite"
    >
      <p
        v-if="link.status.value !== 'idle'"
        class="max-w-xl rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg"
        role="status"
        data-testid="vpm-share-status"
      >
        {{
          link.status.value === 'copied'
            ? t('リンクをコピーしました')
            : t('コピーできませんでした。アドレス欄の URL を共有してください')
        }}
      </p>
    </div>
    <ScreenScaleDialog
      v-if="scaleOpen"
      :mm-per-css-px="scale.mmPerCssPx.value"
      :estimated="scale.estimated.value"
      :calibrated="scale.calibrated.value !== null"
      @save="scale.save"
      @close="scaleOpen = false"
    />
    <ErrorToast ref="toast" />
  </div>
</template>
