<script setup lang="ts">
/**
 * プレイ中の区画の配置(docs/specs/ventilator-screen.md「配置」)。
 * PC(1024 px 以上): 左に PixiJS のキャンバス 1 つ(モニター+呼吸器の画面+操作パネル)、右に three.js のキャンバス 1 つ
 * (患者と機器の 2 つの視点をシザーで上下に描く)・点検・検査。
 * スマホ: 上にモニターと呼吸器の波形をいつも出し、下をタブで切り替える。「操作」のときだけ PixiJS のキャンバスを伸ばして
 * 操作パネルを描き、「機器」「患者」のときだけ three.js を描く(ほかのタブでは描くのを止める。コンテキストは捨てない)。
 * キャンバスはどちらの配置でも同じ要素を使う(作り直して WebGL のコンテキストを増やさない)。
 * 点検は sendAndWait(結果の刻みまで早送り)で送る。渡されなければ send で送り、時間は普通に進む
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import type { RendererLender } from '@/sim/shared/xray/rendererLender'
import type { BedsideLayout } from '@/sim/ventilator/bedside/BedsideScene'
import type { Humidification } from '@/sim/ventilator/bedside/look'
import type { SendCommand } from '@/sim/ventilator/screen/panelRunner'
import type { Command, Site, View } from '@/sim/ventilator/types'
import type { WaitKind } from '@/sim/ventilator/waits'
import type { StageApi, VentTab } from './stage'
import { useBedside3d } from './useBedside3d'
import { useVentScreen } from './useVentScreen'
import { useWideLayout } from './useWideLayout'
import VentBedsidePanel from './VentBedsidePanel.vue'
import VentDomControls from './VentDomControls.vue'
import VentDomMonitorAlarms from './VentDomMonitorAlarms.vue'

const props = withDefaults(
  defineProps<{
    active: boolean
    /** 操作パネルから操作を送る(受け付けられなければ理由で reject) */
    send: SendCommand
    /** 時間のかかる操作(点検・直す)を送り、結果の刻みまで早送りする(VentilatorPlay の sendAndWait) */
    sendAndWait?: (command: Command, kind: WaitKind) => Promise<void>
    /** 早送りの最中 */
    skipping?: boolean
    /** 加湿の方法(症例の tube.humidifier.type。bedside/look.ts の humidificationOf) */
    humidification?: Humidification
    /** three.js のレンダラーを貸す相手(検査のレントゲン。ページの WebGL は 1 つだけ) */
    lender?: RendererLender
  }>(),
  { sendAndWait: undefined, skipping: false, humidification: 'heated', lender: undefined }
)
const tab = defineModel<VentTab>('tab', { required: true })

const TABS: { id: VentTab; label: MessageKey }[] = [
  { id: 'control', label: '操作' },
  { id: 'device', label: '機器' },
  { id: 'patient', label: '患者' },
  { id: 'exam', label: '検査' }
]

const t = useT()
const pixiCanvas = ref<HTMLCanvasElement | null>(null)
const threeCanvas = ref<HTMLCanvasElement | null>(null)
const wide = useWideLayout()
const view = shallowRef<View | null>(null)
const selected = ref<Site | null>(null)
const bedsideError = ref('')
let _channels = 7

const layout = computed(() => (wide.value ? 'wide' : 'compact'))
const showPanel = computed(() => wide.value || tab.value === 'control')
const is3dTab = computed(() => tab.value === 'device' || tab.value === 'patient')
const show3d = computed(() => wide.value || is3dTab.value)
const showExam = computed(() => wide.value || tab.value === 'exam')
/** PC は 2 つの視点を上下に(シザー)、スマホはタブの視点 1 つ */
const bedsideLayout = computed<BedsideLayout>(() =>
  wide.value ? 'split' : tab.value === 'device' ? 'device' : 'patient'
)
const pixi = useVentScreen(pixiCanvas, layout, showPanel, t, command => props.send(command))
// 呼吸器の画面の上の段の「設定」「アラーム」: スマホで「操作」以外のタブを見ているときに押したら、「操作」のタブへ切り替える
let _offReveal: (() => void) | null = null
watch(
  () => pixi.panel.value,
  model => {
    _offReveal?.()
    _offReveal = null
    if (!model) return
    model.panelHidden = () => !showPanel.value
    _offReveal = model.onReveal(() => {
      if (!wide.value) tab.value = 'control'
    })
  },
  { immediate: true }
)
onBeforeUnmount(() => _offReveal?.())
const render3d = computed(() => props.active && show3d.value)
const bedside = useBedside3d(threeCanvas, {
  active: render3d,
  layout: bedsideLayout,
  view,
  humidification: computed(() => props.humidification),
  selected,
  lender: props.lender
})

function _setView(next: View): void {
  view.value = next
  pixi.setView(next)
}

/** 3D の印を押す */
function onPick(event: MouseEvent): void {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const site = bedside.pick(event.clientX - rect.left, event.clientY - rect.top)
  if (site) selected.value = site
}

async function runBedside(type: 'inspect' | 'fix', site: Site): Promise<void> {
  bedsideError.value = ''
  const command: Command = { type, site }
  try {
    if (props.sendAndWait) await props.sendAndWait(command, 'bedside')
    else await props.send(command)
  } catch (error) {
    bedsideError.value = error instanceof Error ? error.message : String(error)
  }
}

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
  setView: _setView,
  stop: () => pixi.stop(),
  fit: () => pixi.fit()
})
</script>

<template>
  <div>
    <div class="grid gap-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" data-testid="vent-stage">
      <div class="relative">
        <canvas
          ref="pixiCanvas"
          class="block w-full touch-pan-y rounded-lg bg-[#070b14]"
          :style="{ aspectRatio: pixi.aspect.value }"
          role="img"
          :aria-label="t('生体情報モニタと人工呼吸器の画面')"
          data-testid="vent-pixi"
        />
        <p
          v-if="pixi.lost.value"
          class="absolute inset-0 grid place-items-center bg-black/60 p-4 text-center text-sm text-white"
        >
          {{ t('波形の画面のコンテキストを失いました。戻るのを待っています。') }}
        </p>
        <VentDomControls
          :panel="pixi.panel.value"
          :version="pixi.panelVersion.value"
          :view="pixi.view.value"
          :holds-always="wide"
        />
        <VentDomMonitorAlarms
          :panel="pixi.monitorPanel.value"
          :version="pixi.monitorVersion.value"
          :view="pixi.view.value"
        />
      </div>
      <div v-show="show3d || showExam" class="flex flex-col gap-2">
        <div
          v-show="show3d"
          class="relative overflow-hidden rounded-lg bg-slate-200"
          :class="wide ? 'aspect-[4/5]' : 'aspect-[6/5]'"
        >
          <canvas
            ref="threeCanvas"
            class="block h-full w-full cursor-pointer"
            role="img"
            :aria-label="
              t('ベッドサイドの 3D(患者と呼吸器・回路。輪を押すと点検する場所を選びます)')
            "
            data-testid="vent-three"
            @click="onPick"
          />
          <template v-if="wide">
            <span
              class="absolute top-1 left-2 rounded bg-white/80 px-1.5 text-xs font-bold text-slate-700"
            >
              {{ t('患者') }}
            </span>
            <span
              class="absolute top-1/2 left-2 mt-1 rounded bg-white/80 px-1.5 text-xs font-bold text-slate-700"
            >
              {{ t('機器') }}
            </span>
            <div class="absolute inset-x-0 top-1/2 h-0.5 bg-white" />
          </template>
          <p
            v-if="bedside.state.value === 'lost' || bedside.state.value === 'failed'"
            class="absolute inset-0 grid place-items-center bg-white/70 p-4 text-center text-sm text-slate-700"
          >
            {{
              bedside.state.value === 'lost'
                ? t('3D の表示が止まりました。戻るのを待っています。')
                : t('3D を始められませんでした。')
            }}
          </p>
        </div>
        <VentBedsidePanel
          v-show="show3d"
          v-model:selected="selected"
          :view="view"
          :skipping="skipping"
          @inspect="runBedside('inspect', $event)"
          @fix="runBedside('fix', $event)"
        />
        <p v-if="bedsideError" class="text-sm text-red-700" role="alert">{{ bedsideError }}</p>
        <div v-show="showExam">
          <slot name="exam" />
        </div>
      </div>
    </div>
    <div
      v-if="!wide"
      role="tablist"
      class="sticky bottom-0 mt-2 grid grid-cols-4 gap-1 bg-white/90 py-1"
      data-testid="vent-tabs"
    >
      <button
        v-for="item in TABS"
        :key="item.id"
        type="button"
        role="tab"
        :aria-selected="tab === item.id"
        :data-testid="`vent-tab-${item.id}`"
        class="rounded-lg px-2 py-2 text-sm font-bold"
        :class="
          tab === item.id
            ? 'bg-teal-700 text-white'
            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
        "
        @click="tab = item.id"
      >
        {{ t(item.label) }}
      </button>
    </div>
  </div>
</template>
