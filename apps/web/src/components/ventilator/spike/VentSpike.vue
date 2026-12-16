<script setup lang="ts">
/**
 * 人工呼吸器マスターの描画の試作(docs/specs/ventilator-screen.md の手順 1)。
 * スマホの縦向きの配置で、PixiJS のキャンバス 1 つ(モニター+呼吸器の波形)と three.js のレンダラー 1 つを同時に動かし、
 * タブの切り替えとコンテキストの安定を実機で測る。波形・場面は仮のもので、WebAssembly は使わない。
 * three.js が作れない端末の切り分けのため、方式 C(PixiJS を止める)・D(PixiJS を WebGL に固定)と、
 * WebGL の診断(事前の確認・作り方の試し・作ったコンテキストの数)を結果の文に出す。
 * 既定は方式 E(PixiJS を canvas(2D)で描き、ページの WebGL は three.js の 1 つだけ)。実機で WebGL を 2 つ持つと
 * GPU のリセットで両方を同時に失い、繰り返すと Chrome がサイトの WebGL を止めたため
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import type { BedsideView } from '@/sim/ventilator/spike/bedsideScene'
import { glContextCounts, installGlContextCounter } from '@/sim/ventilator/spike/glContextCounter'
import {
  DEFAULT_SPIKE_MODE,
  formatSpikeReport,
  pixiConfigOf,
  type SpikeMode,
  type SpikeReport
} from '@/sim/ventilator/spike/spikeReport'
import SpikeMeasurePanel from './SpikeMeasurePanel.vue'
import { useSpikePixi } from './useSpikePixi'
import { useSpikeThree } from './useSpikeThree'

type SpikeTab = 'control' | 'device' | 'patient' | 'exam'

const TABS: Array<{ id: SpikeTab; label: MessageKey }> = [
  { id: 'control', label: '操作' },
  { id: 'device', label: '機器' },
  { id: 'patient', label: '患者' },
  { id: 'exam', label: '検査' }
]

// PixiJS・three.js がコンテキストを作る前に数え始める
installGlContextCounter()

const t = useT()
const pixiCanvas = ref<HTMLCanvasElement | null>(null)
const threeCanvas = ref<HTMLCanvasElement | null>(null)
const tab = ref<SpikeTab>('control')
const mode = ref<SpikeMode>(DEFAULT_SPIKE_MODE)
const shadows = ref(true)
const autoSeconds = ref<number | null>(null)
const switches = ref(0)
const nowMs = ref(performance.now())
const startedAt = ref(performance.now())
const hidden = { count: 0, ms: 0, at: -1 }
let _heapMaxMb = 0
let _autoTimer = 0
let _clock = 0

const is3d = computed(() => tab.value === 'device' || tab.value === 'patient')
const view = computed<BedsideView>(() => (tab.value === 'device' ? 'device' : 'patient'))
const showPanel = computed(() => tab.value === 'control')

const pixiConfig = computed(() => pixiConfigOf(mode.value))
const pixi = useSpikePixi(pixiCanvas, showPanel, pixiConfig)
// C・D・E は PixiJS を止める・作り直すのが済んでから three.js を作る(A・B はこれまでどおりすぐ作る)
const threeAllowed = computed(
  () => mode.value === 'keep' || mode.value === 'discard' || pixi.settled.value
)
const {
  state: threeState,
  reason: threeReason,
  canvasKey,
  placed,
  ...three
} = useSpikeThree(threeCanvas, is3d, view, mode, shadows, threeAllowed)

const live = computed(() => {
  const now = nowMs.value
  const { current: pixiFps, ...pixiReport } = pixi.report(now)
  const { current: threeFps, ...threeReport } = three.report(now)
  const report: SpikeReport = {
    mode: mode.value,
    elapsedS: (now - startedAt.value) / 1000,
    autoSeconds: autoSeconds.value,
    tabSwitches: switches.value,
    hidden: { count: hidden.count, seconds: Math.round(hidden.ms / 100) / 10 },
    pixi: pixiReport,
    three: threeReport,
    contexts: glContextCounts(),
    webgpu: 'gpu' in navigator,
    heap: _heap(),
    viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}`,
    userAgent: navigator.userAgent
  }
  return { pixiFps, threeFps, report, text: formatSpikeReport(report, t) }
})

function _heap(): SpikeReport['heap'] {
  const memory: unknown = Reflect.get(performance, 'memory')
  if (typeof memory !== 'object' || memory === null) return null
  const used: unknown = Reflect.get(memory, 'usedJSHeapSize')
  if (typeof used !== 'number') return null
  const usedMb = Math.round(used / 1e5) / 10
  _heapMaxMb = Math.max(_heapMaxMb, usedMb)
  return { usedMb, maxMb: _heapMaxMb }
}

function selectTab(next: SpikeTab): void {
  if (next === tab.value) return
  tab.value = next
  switches.value++
}

function _nextTab(): void {
  const index = TABS.findIndex(item => item.id === tab.value)
  selectTab(TABS[(index + 1) % TABS.length]!.id)
}

/** 測り直す(経過・回数・fps を 0 に戻す) */
function reset(): void {
  pixi.reset()
  three.reset()
  switches.value = 0
  hidden.count = 0
  hidden.ms = 0
  _heapMaxMb = 0
  startedAt.value = performance.now()
  nowMs.value = performance.now()
}

function _onVisibility(): void {
  if (document.hidden) hidden.at = performance.now()
  else if (hidden.at >= 0) {
    hidden.count++
    hidden.ms += performance.now() - hidden.at
    hidden.at = -1
  }
}

// 方式・影を変えたら測り直す(結果は方式ごとに 1 つ)
watch([mode, shadows], reset)

watch(autoSeconds, seconds => {
  clearInterval(_autoTimer)
  _autoTimer = seconds ? window.setInterval(_nextTab, seconds * 1000) : 0
})

onMounted(() => {
  _clock = window.setInterval(() => (nowMs.value = performance.now()), 1000)
  document.addEventListener('visibilitychange', _onVisibility)
})

onBeforeUnmount(() => {
  clearInterval(_clock)
  clearInterval(_autoTimer)
  document.removeEventListener('visibilitychange', _onVisibility)
})
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
    <div class="mx-auto w-full max-w-[420px]" data-testid="vent-spike-stage">
      <canvas
        v-if="pixiConfig !== 'off'"
        ref="pixiCanvas"
        :key="pixiConfig"
        class="block w-full rounded-xl bg-[#070b14]"
        :class="showPanel ? 'aspect-[720/1400]' : 'aspect-[720/800]'"
        role="img"
        :aria-label="t('生体情報モニタと呼吸器の波形(試作の仮の波形)')"
      />
      <p
        v-else
        class="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-600"
        data-testid="vent-spike-pixi-off"
      >
        {{ t('方式 C: PixiJS を止めています(three.js だけを動かしています)。') }}
      </p>
      <div
        v-show="is3d"
        class="relative mt-2 aspect-[720/600] overflow-hidden rounded-xl bg-slate-200"
      >
        <canvas
          v-if="placed"
          ref="threeCanvas"
          :key="canvasKey"
          class="block h-full w-full"
          role="img"
          :aria-label="t('ベッドサイドの 3D(試作の仮の場面)')"
        />
        <p
          v-if="threeState === 'lost' || threeState === 'failed'"
          class="absolute inset-0 grid place-items-center bg-white/70 p-4 text-center text-sm text-slate-700"
        >
          {{
            threeState === 'lost'
              ? t('3D の表示が止まりました。戻るのを待っています。')
              : `${t('3D を始められませんでした。')} ${threeReason}`
          }}
        </p>
      </div>
      <div
        v-if="tab === 'exam'"
        class="mt-2 grid aspect-[720/600] place-items-center rounded-xl border border-slate-300 bg-white p-4 text-center text-sm text-slate-600"
      >
        {{ t('検査の区画です。試作では HTML の仮の文だけで、WebGL は動かしません。') }}
      </div>
      <div role="tablist" class="mt-2 grid grid-cols-4 gap-1">
        <button
          v-for="item in TABS"
          :key="item.id"
          type="button"
          role="tab"
          :aria-selected="tab === item.id"
          :data-testid="`vent-spike-tab-${item.id}`"
          class="rounded-lg px-2 py-2 text-sm font-bold"
          :class="
            tab === item.id
              ? 'bg-teal-700 text-white'
              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          "
          @click="selectTab(item.id)"
        >
          {{ t(item.label) }}
        </button>
      </div>
      <p v-if="pixi.failed.value" class="mt-2 text-sm text-red-700">
        {{ t('波形の画面を始められませんでした。') }} {{ pixi.failed.value }}
      </p>
    </div>
    <SpikeMeasurePanel
      v-model:mode="mode"
      v-model:auto-seconds="autoSeconds"
      v-model:shadows="shadows"
      :text="live.text"
      :pixi-fps="live.pixiFps"
      :three-fps="live.threeFps"
      :pixi-lost="pixi.lostNow.value"
      @reset="reset"
    />
  </div>
</template>
