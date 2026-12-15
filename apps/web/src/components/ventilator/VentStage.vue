<script setup lang="ts">
/** 病室から機器へ寄り、液晶の位置に PixiJS の同じキャンバスを重ねて操作する。 */
import { computed, ref, shallowRef, watch } from 'vue'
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
import VentBedsidePanel from '@/components/ventilator/VentBedsidePanel.vue'
import VentDomControls from '@/components/ventilator/VentDomControls.vue'
import VentDomMonitorAlarms from '@/components/ventilator/VentDomMonitorAlarms.vue'
import VentLayoutBar from '@/components/ventilator/VentLayoutBar.vue'
import VentViewBar from '@/components/ventilator/VentViewBar.vue'

const props = defineProps<{
  active: boolean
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
const tools = ref<HTMLElement | null>(null)
const examPanel = ref<HTMLElement | null>(null)
const view = shallowRef<View | null>(null)
const selected = ref<Site | null>(null)
const bedsideError = ref('')
let _channels = 7

const overview = computed(() => desktop.value && preference.value)
const fill = computed(() => props.fullscreen && !desktop.value)
const bedside = useBedside3d(threeCanvas, {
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
const pixi = useVentScreen(pixiCanvas, layout, showControls, showMonitor, t, command =>
  props.send(command)
)
const inspecting = computed(
  () => overview.value || tab.value === 'device' || tab.value === 'patient'
)
const sidebar = computed(() => inspecting.value || tab.value === 'exam')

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
    : 'aspect-[720/632] w-[min(99cqw,113cqh)]'
})

function _initialOverview(): boolean {
  try {
    return localStorage.getItem(_modeKey) !== 'immersive'
  } catch {
    return true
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
  const list = tools.value
  if (!list) return
  list.scrollTop = to === 'exam' ? (examPanel.value?.offsetTop ?? 0) : 0
}

function _pick(event: MouseEvent): void {
  const rect = threeCanvas.value?.getBoundingClientRect()
  if (!rect) return
  const hit = bedside.pick(event.clientX - rect.left, event.clientY - rect.top)
  if (hit?.site) {
    selected.value = hit.site
    if (overview.value) _jump('inspect')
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
watch(tab, () => tools.value?.scrollTo({ top: 0 }))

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
    class="overflow-hidden rounded-xl bg-ink-900"
    :class="fill ? 'flex min-h-64 flex-1 flex-col' : ''"
  >
    <div class="flex shrink-0 items-center bg-ink-900">
      <VentLayoutBar
        v-if="desktop"
        :model-value="preference"
        @update:model-value="_mode"
        @jump="_jump"
      />
      <VentViewBar v-if="!overview" v-model="tab" class="min-w-0 flex-1" />
    </div>
    <div
      :class="
        overview
          ? 'grid grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)] grid-rows-[auto_1fr] gap-2 bg-slate-100 p-2'
          : fill
            ? 'flex min-h-0 flex-1 flex-col sm:landscape:flex-row'
            : 'flex flex-col lg:flex-row'
      "
    >
      <div
        :class="
          overview
            ? 'contents'
            : fill
              ? 'relative min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-800 [container-type:size]'
              : 'relative h-[clamp(320px,58svh,670px)] max-h-[max(240px,calc(100svh-58px))] min-w-0 flex-1 basis-auto overflow-hidden bg-slate-800 [container-type:size] sm:h-[clamp(380px,calc(100svh-258px),760px)] lg:basis-0'
        "
      >
        <div
          class="relative overflow-hidden"
          :class="
            overview ? 'col-start-2 row-start-1 aspect-[6/5] w-full rounded-lg' : 'h-full w-full'
          "
        >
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
            @click="_pick"
          />
          <template v-if="overview">
            <span
              class="pointer-events-none absolute top-1 left-1 rounded bg-ink-950/70 px-2 py-0.5 text-xs font-bold text-white"
              >{{ t('患者') }}</span
            >
            <div class="pointer-events-none absolute inset-x-0 top-1/2 border-t-2 border-white">
              <span
                class="mt-1 ml-1 inline-block rounded bg-ink-950/70 px-2 py-0.5 text-xs font-bold text-white"
                >{{ t('回路点検') }}</span
              >
            </div>
          </template>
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
            class="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink-950/75 px-4 py-2 text-center text-xs whitespace-nowrap text-white"
          >
            {{ t('機器をタップすると画面に近づきます。') }}
          </p>
        </div>
        <div
          ref="overlay"
          :class="
            overview
              ? 'relative col-start-1 row-span-2 row-start-1 self-start overflow-hidden rounded-lg bg-[#070b14]'
              : [
                  'absolute inset-0 flex flex-col items-center overflow-auto transition-[opacity,filter,scale] motion-reduce:transition-none',
                  focused
                    ? 'scale-100 opacity-100 blur-none duration-200 ease-out'
                    : 'pointer-events-none scale-[0.97] opacity-0 blur-md duration-150 ease-in',
                  pixi.open.value || unavailable ? 'bg-[#080f1c]' : wide ? '' : 'bg-ink-950/25'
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
      <div
        class="min-w-0 overflow-hidden"
        :class="
          overview
            ? 'relative col-start-2 row-start-2 min-h-0 rounded-lg'
            : fill
              ? sidebar
                ? 'h-[42%] w-full shrink-0 rounded-lg sm:landscape:h-full sm:landscape:w-[42%]'
                : 'hidden'
              : 'transition-[width] duration-500 motion-reduce:transition-none lg:shrink-0 ' +
                (sidebar ? 'w-full lg:w-[34%]' : 'h-0 lg:h-auto lg:w-0')
        "
        :inert="!sidebar"
      >
        <div
          ref="tools"
          :class="
            overview
              ? 'absolute inset-0 space-y-2 overflow-y-auto'
              : fill
                ? 'h-full overflow-y-auto'
                : 'overflow-auto lg:h-[clamp(380px,calc(100svh-258px),760px)] lg:min-w-80'
          "
        >
          <VentBedsidePanel
            v-show="inspecting"
            v-model:selected="selected"
            :view="view"
            :skipping="skipping"
            @inspect="_run('inspect', $event)"
            @fix="_run('fix', $event)"
          />
          <p v-if="bedsideError" class="text-sm text-red-700" role="alert">{{ bedsideError }}</p>
          <div v-show="overview || tab === 'exam'" ref="examPanel"><slot name="exam" /></div>
        </div>
      </div>
    </div>
    <VentDomControls
      v-show="showControls"
      :panel="pixi.panel.value"
      :version="pixi.panelVersion.value"
      :view="pixi.view.value"
      :holds-always="wide"
    />
    <VentDomMonitorAlarms
      v-show="showMonitor"
      :panel="pixi.monitorPanel.value"
      :version="pixi.monitorVersion.value"
      :view="pixi.view.value"
    />
  </div>
</template>
