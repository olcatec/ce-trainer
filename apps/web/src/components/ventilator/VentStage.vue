<script setup lang="ts">
/** 病室から機器へ寄り、液晶の位置に PixiJS の同じキャンバスを重ねて操作する。 */
import { mdiCameraRetakeOutline } from '@mdi/js'
import { computed, ref, shallowRef, watch } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import type { RendererLender } from '@/sim/shared/xray/rendererLender'
import type { Humidification } from '@/sim/ventilator/bedside/look'
import type { SendCommand } from '@/sim/ventilator/screen/panelRunner'
import type { Command, Site, View } from '@/sim/ventilator/types'
import type { WaitKind } from '@/sim/ventilator/waits'
import type { StageApi, VentTab } from '@/components/ventilator/stage'
import { useBedside3d } from '@/components/ventilator/useBedside3d'
import { useVentScreen } from '@/components/ventilator/useVentScreen'
import { useWideLayout } from '@/components/ventilator/useWideLayout'
import VentAlarmBadges from '@/components/ventilator/VentAlarmBadges.vue'
import VentBedsidePanel from '@/components/ventilator/VentBedsidePanel.vue'
import VentDomControls from '@/components/ventilator/VentDomControls.vue'
import VentDomMonitorAlarms from '@/components/ventilator/VentDomMonitorAlarms.vue'
import VentLayoutBar from '@/components/ventilator/VentLayoutBar.vue'
import VentToolDock from '@/components/ventilator/VentToolDock.vue'
import VentViewBar from '@/components/ventilator/VentViewBar.vue'

const props = defineProps<{
  sex: 'male' | 'female'
  active: boolean
  questions: 'open' | 'closed' | null
  /** 症例でしばらく経ったときに印(!)を出す画面 */
  alerts?: VentTab[]
  fullscreen: boolean
  send: SendCommand
  sendAndWait: (command: Command, kind: WaitKind) => Promise<void>
  skipping: boolean
  humidification: Humidification
  lender: RendererLender
  xrayImages: Record<number, string>
  xrayFailed: boolean
}>()
const tab = defineModel<VentTab>('tab', { required: true })
const t = useT()
const pixiCanvas = ref<HTMLCanvasElement | null>(null)
const threeCanvas = ref<HTMLCanvasElement | null>(null)
const overlay = ref<HTMLElement | null>(null)
const desktop = useWideLayout()
const _modeKey = 'ventilator.desktop.layout'
const preference = ref(_initialOverview())
const frame = ref<HTMLElement | null>(null)
const toolOpen = ref(false)
const tileTool = ref<'inspect' | 'exam'>('inspect')
const view = shallowRef<View | null>(null)
const selected = ref<Site | null>(null)
const bedsideError = ref('')
let _channels = 7

const overview = computed(() => desktop.value && preference.value)
const fill = computed(() => props.fullscreen && !desktop.value)
const bedside = useBedside3d(threeCanvas, {
  sex: props.sex,
  frame,
  active: computed(() => props.active),
  target: computed(() => (overview.value ? 'overview' : tab.value)),
  source: pixiCanvas,
  view,
  selected,
  humidification: computed(() => props.humidification),
  images: computed(() => props.xrayImages),
  failed: computed(() => props.xrayFailed),
  lender: props.lender
})
const unavailable = computed(
  () => bedside.state.value === 'lost' || bedside.state.value === 'failed'
)
const arrived = computed(() => unavailable.value || bedside.settled.value === tab.value)
const surface = computed(() => (unavailable.value ? tab.value : bedside.settled.value))
const showControls = computed(() => overview.value || surface.value === 'control')
// 消灯中も画面の位置は保つ。操作パネルとキーボードの入口だけを閉じる。
const canOperate = computed(() => showControls.value && view.value?.power !== 'off')
const showMonitor = computed(() => overview.value || surface.value === 'monitor')
const focused = computed(
  () => overview.value || (arrived.value && (showControls.value || showMonitor.value))
)
const wide = computed(() => desktop.value || bedside.landscape.value)
// 病室の機器は横長の液晶。寄り切ったときだけ手元の画面幅に合わせる。
const layout = computed(() =>
  overview.value
    ? 'overview'
    : !wide.value && (showControls.value || showMonitor.value)
      ? 'compact'
      : 'wide'
)
const pixi = useVentScreen(pixiCanvas, layout, canOperate, showMonitor, t, command =>
  props.send(command)
)
const tool = computed(() =>
  overview.value
    ? tileTool.value
    : tab.value === 'patient' || tab.value === 'device'
      ? 'inspect'
      : tab.value === 'exam'
        ? 'exam'
        : null
)
const inset = computed(() =>
  desktop.value && !overview.value && props.questions === 'closed'
    ? 'lg:top-33 lg:bottom-19'
    : 'lg:inset-y-19'
)
const shift = computed(
  () =>
    desktop.value &&
    !overview.value &&
    (props.questions === 'open' || (tool.value && toolOpen.value))
)

// 液晶の縦横比は atlas.ts に合わせる。設定パネルは読める幅を優先し、縦にスクロールできる。
const crop = computed(() => {
  if (overview.value) return 'w-full'
  if (showMonitor.value)
    return wide.value
      ? 'aspect-[1200/672] w-[min(94cqw,160.714cqh)]'
      : 'aspect-[720/432] w-[min(99cqw,150cqh)]'
  if (pixi.open.value)
    return wide.value
      ? 'aspect-[1200/1042] w-[min(100cqw,max(760px,115cqh))]'
      : 'aspect-[720/1304] w-[min(100cqw,max(400px,55cqh))]'
  return wide.value
    ? 'aspect-[1200/652] w-[min(94cqw,165.644cqh)]'
    : 'aspect-[720/948] w-[min(99cqw,75.2cqh)]'
})

function _initialOverview(): boolean {
  try {
    return localStorage.getItem(_modeKey) === 'overview'
  } catch {
    return false
  }
}

function _mode(tiled: boolean): void {
  if (preference.value === tiled) return
  preference.value = tiled
  if (!tiled) tab.value = 'room'
  try {
    localStorage.setItem(_modeKey, tiled ? 'overview' : 'immersive')
  } catch {
    // 保存できない端末でも、いまのプレイには反映する。
  }
}

function _jump(to: 'inspect' | 'exam'): void {
  tileTool.value = to
  toolOpen.value = true
}

/** 押した位置(ドラッグでカメラを動かした後の click では選ばない) */
let _downAt: { x: number; y: number } | null = null
function _down(event: PointerEvent): void {
  _downAt = { x: event.clientX, y: event.clientY }
}

function _pick(event: MouseEvent): void {
  if (_downAt && Math.hypot(event.clientX - _downAt.x, event.clientY - _downAt.y) > 8) return
  const rect = threeCanvas.value?.getBoundingClientRect()
  if (!rect) return
  const hit = bedside.pick(event.clientX - rect.left, event.clientY - rect.top)
  if (hit?.site) {
    selected.value = hit.site
    _jump('inspect')
  } else if (hit?.view) tab.value = hit.view
}

async function _run(type: 'inspect' | 'fix', site: Site): Promise<void> {
  bedsideError.value = ''
  try {
    await props.sendAndWait({ type, site }, 'bedside')
  } catch (error) {
    bedsideError.value = error instanceof Error ? error.message : String(error)
  }
}

watch([surface, pixi.open], () => overlay.value?.scrollTo({ top: 0 }))
watch(
  [tab, overview],
  () => {
    toolOpen.value = !overview.value && tool.value !== null
  },
  { immediate: true }
)

defineExpose<StageApi>({
  start: (spec, channels, intervalMs, first) => {
    _channels = channels
    view.value = first
    return pixi.start(spec, channels, intervalMs, first)
  },
  pushFrame: frame => {
    view.value = frame.view
    bedside.pushSamples(frame.samples, _channels)
    pixi.pushFrame(frame)
  },
  setView: next => {
    view.value = next
    pixi.setView(next)
  },
  stop: () => pixi.stop(),
  fit: () => pixi.fit()
})
</script>

<template>
  <div
    data-testid="vent-stage"
    class="relative overflow-hidden rounded-xl bg-ink-900 lg:min-h-0 lg:flex-1 lg:rounded-none"
    :class="fill ? 'flex min-h-64 flex-1 flex-col' : ''"
  >
    <div
      class="flex shrink-0 items-center bg-ink-900 lg:absolute lg:bottom-3 lg:left-1/2 lg:z-20 lg:w-max lg:max-w-[calc(100%-1.5rem)] lg:-translate-x-1/2 lg:rounded-xl lg:border lg:border-white/15 lg:bg-ink-950/90 lg:shadow-xl lg:backdrop-blur-md"
    >
      <VentLayoutBar
        v-if="desktop"
        :model-value="preference"
        @update:model-value="_mode"
        @jump="_jump"
      />
      <VentViewBar v-if="!overview" v-model="tab" :alerts="alerts ?? []" class="min-w-0 flex-1" />
    </div>
    <div
      :class="
        desktop
          ? 'h-full'
          : fill
            ? 'flex min-h-0 flex-1 flex-col sm:landscape:flex-row'
            : 'flex flex-col'
      "
    >
      <div
        class="relative min-h-0 min-w-0 overflow-hidden bg-slate-800 [container-type:size]"
        :class="
          desktop
            ? 'h-full'
            : fill
              ? 'flex-1'
              : tab === 'exam'
                ? 'h-[clamp(200px,30svh,340px)]'
                : 'h-[clamp(320px,58svh,670px)] max-h-[max(240px,calc(100svh-58px))] sm:h-[clamp(380px,calc(100svh-258px),760px)]'
        "
      >
        <div class="relative h-full w-full overflow-hidden">
          <canvas
            ref="threeCanvas"
            class="block h-full w-full touch-pan-y transition-[filter] duration-150 motion-reduce:transition-none"
            :class="[
              bedside.blur.value ? 'blur-md' : 'blur-none',
              overview || (!showControls && !showMonitor) ? 'cursor-pointer' : ''
            ]"
            role="img"
            :aria-label="
              overview
                ? t('ベッドサイドの 3D(患者と呼吸器・回路。輪を押すと点検する場所を選びます)')
                : t('病室の 3D。機器や患者を押して近づきます。')
            "
            data-testid="vent-three"
            @pointerdown="_down"
            @click="_pick"
          />
          <VentAlarmBadges
            v-if="!overview && (tab === 'room' || tab === 'patient' || tab === 'device')"
            :view="view"
            @open="next => (tab = next)"
          />
          <button
            v-if="bedside.moved.value && !overview && bedside.state.value === 'ready'"
            type="button"
            data-testid="vent-camera-reset"
            class="absolute bottom-16 left-3 z-10 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-ink-950/90 px-3 text-sm font-bold text-white shadow-md hover:bg-ink-900 lg:top-19 lg:bottom-auto"
            @click="bedside.resetView()"
          >
            <SvgIcon :path="mdiCameraRetakeOutline" :size="18" class="text-teal-300" />
            {{ t('視点を戻す') }}
          </button>
          <!-- カメラの注視領域だけを重ねた操作部に合わせる。描画は常に全面。 -->
          <div
            ref="frame"
            data-testid="vent-camera-frame"
            class="pointer-events-none absolute inset-y-0 transition-[left,right] duration-500 motion-reduce:transition-none"
            :class="[
              inset,
              overview
                ? 'right-0 left-[min(57cqw,max(38rem,calc(110cqh-9rem)))]'
                : shift
                  ? 'right-[min(calc(34vw+1rem),29rem)] left-0'
                  : 'inset-x-0'
            ]"
          >
            <template v-if="overview">
              <span
                class="absolute top-0 left-2 rounded bg-ink-950/75 px-2 py-1 text-xs font-bold text-white"
                >{{ t('患者') }}</span
              >
              <div class="absolute inset-x-0 top-1/2 border-t border-white/70">
                <span
                  class="mt-1 ml-2 inline-block rounded bg-ink-950/75 px-2 py-1 text-xs font-bold text-white"
                  >{{ t('回路点検') }}</span
                >
              </div>
            </template>
          </div>
          <p
            v-if="unavailable && (overview || !focused)"
            role="alert"
            class="absolute inset-0 grid place-items-center bg-white/90 p-4 text-center text-sm text-slate-700"
          >
            {{
              bedside.state.value === 'lost'
                ? t('3D の表示が止まりました。戻るのを待っています。')
                : t('3D を始められませんでした。')
            }}
          </p>
          <p
            v-else-if="!overview && tab === 'room' && arrived"
            class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[92%] -translate-x-1/2 rounded-full bg-ink-950/75 px-4 py-2 text-center text-xs text-white lg:bottom-20"
          >
            {{ t('ドラッグで回す・ピンチやホイールで寄る。機器を押すと近づきます。') }}
          </p>
        </div>
        <div
          ref="overlay"
          :class="
            overview
              ? 'absolute inset-y-19 left-3 flex w-[calc(min(57cqw,max(38rem,110cqh-9rem))-1.5rem)] flex-col overflow-y-auto overscroll-contain rounded-xl shadow-xl'
              : [
                  'absolute inset-0 flex flex-col items-center overflow-auto [container-type:size] transition-[opacity,filter,scale] motion-reduce:transition-none',
                  inset,
                  shift ? 'right-[min(calc(34vw+1rem),29rem)]' : '',
                  focused
                    ? 'scale-100 opacity-100 blur-none duration-200 ease-out'
                    : 'pointer-events-none scale-[0.97] opacity-0 blur-md duration-150 ease-in',
                  unavailable || (pixi.open.value && !desktop)
                    ? 'bg-[#080f1c]'
                    : wide
                      ? ''
                      : 'bg-ink-950/25'
                ]
          "
          :aria-hidden="!focused"
          :inert="!focused"
          data-testid="vent-display"
        >
          <div
            class="relative my-auto shrink-0 overflow-hidden rounded-md bg-[#070b14]"
            :class="crop"
          >
            <canvas
              ref="pixiCanvas"
              class="block h-auto w-full touch-pan-y"
              :class="
                overview
                  ? 'relative'
                  : showMonitor
                    ? 'absolute top-0 left-0'
                    : 'absolute bottom-0 left-0'
              "
              role="img"
              :aria-label="
                overview
                  ? t('生体情報モニタと人工呼吸器の画面')
                  : showMonitor
                    ? t('生体情報モニタ')
                    : t('人工呼吸器')
              "
              data-testid="vent-pixi"
            />
          </div>
          <p
            v-if="pixi.lost.value"
            class="absolute inset-0 grid place-items-center bg-black/60 p-4 text-center text-sm text-white"
          >
            {{ t('波形の画面のコンテキストを失いました。戻るのを待っています。') }}
          </p>
        </div>
      </div>
      <VentToolDock
        :questions="questions"
        :desktop="desktop"
        :fill="fill"
        :overview="overview"
        :tool="tool"
        v-model="toolOpen"
      >
        <VentBedsidePanel
          v-show="tool === 'inspect'"
          v-model:selected="selected"
          :view="view"
          :skipping="skipping"
          @inspect="_run('inspect', $event)"
          @fix="_run('fix', $event)"
        />
        <p v-if="bedsideError" class="text-sm text-red-700" role="alert">{{ bedsideError }}</p>
        <div v-show="tool === 'exam'"><slot name="exam" /></div>
      </VentToolDock>
    </div>
    <VentDomControls
      class="lg:focus-within:absolute lg:focus-within:inset-x-4 lg:focus-within:bottom-20 lg:focus-within:z-30 lg:focus-within:max-h-[55%] lg:focus-within:overflow-y-auto"
      v-if="canOperate"
      :panel="pixi.panel.value"
      :version="pixi.panelVersion.value"
      :view="pixi.view.value"
      :holds-always="wide"
    />
    <VentDomMonitorAlarms
      class="lg:focus-within:absolute lg:focus-within:inset-x-4 lg:focus-within:top-18 lg:focus-within:z-30 lg:focus-within:max-h-[55%] lg:focus-within:overflow-y-auto"
      v-show="showMonitor"
      :panel="pixi.monitorPanel.value"
      :version="pixi.monitorVersion.value"
      :view="pixi.view.value"
    />
  </div>
</template>
