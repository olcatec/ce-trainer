<script setup lang="ts">
/**
 * プレイ中の区画の配置(docs/specs/ventilator-screen.md「配置」)。
 * PC(1024 px 以上): 左に PixiJS のキャンバス 1 つ(モニター+呼吸器の画面+操作パネル)、右に three.js のキャンバス 1 つと検査。
 * スマホ: 上にモニターと呼吸器の波形をいつも出し、下をタブで切り替える。「操作」のときだけ PixiJS のキャンバスを伸ばして
 * 操作パネルを描き、「機器」「患者」のときだけ three.js を描く(ほかのタブでは描くのを止める。コンテキストは捨てない)。
 * キャンバスはどちらの配置でも同じ要素を使う(作り直して WebGL のコンテキストを増やさない)
 */
import { computed, ref } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import type { SendCommand } from '@/sim/ventilator/screen/panelRunner'
import type { BedsideView } from '@/sim/ventilator/spike/bedsideScene'
import type { StageApi, VentTab } from './stage'
import { useBedside3d } from './useBedside3d'
import { useVentScreen } from './useVentScreen'
import { useWideLayout } from './useWideLayout'
import VentDomControls from './VentDomControls.vue'

const props = defineProps<{
  active: boolean
  /** 操作パネルから操作を送る(受け付けられなければ理由で reject) */
  send: SendCommand
}>()
const tab = defineModel<VentTab>('tab', { required: true })

const TABS: { id: VentTab; label: MessageKey }[] = [
  { id: 'control', label: '操作' },
  { id: 'device', label: '機器' },
  { id: 'patient', label: '患者' },
  { id: 'exam', label: '検査' }
]
const VIEWS: { id: BedsideView; label: MessageKey }[] = [
  { id: 'patient', label: '患者' },
  { id: 'device', label: '機器' }
]

const t = useT()
const pixiCanvas = ref<HTMLCanvasElement | null>(null)
const threeCanvas = ref<HTMLCanvasElement | null>(null)
const wide = useWideLayout()
/** PC の 3D の視点(手順 5 で 2 つの視点をシザーで並べるまでの仮の切り替え) */
const wideView = ref<BedsideView>('patient')

const layout = computed(() => (wide.value ? 'wide' : 'compact'))
const showPanel = computed(() => wide.value || tab.value === 'control')
const is3dTab = computed(() => tab.value === 'device' || tab.value === 'patient')
const show3d = computed(() => wide.value || is3dTab.value)
const showExam = computed(() => wide.value || tab.value === 'exam')
const bedsideView = computed<BedsideView>(() =>
  wide.value ? wideView.value : tab.value === 'device' ? 'device' : 'patient'
)
/** キャンバスの縦横比(sim/ventilator/screen/layout.ts の幅と高さに合わせる) */
const pixiAspect = computed(() =>
  wide.value ? 'aspect-[1200/1164]' : showPanel.value ? 'aspect-[720/1528]' : 'aspect-[720/904]'
)

const pixi = useVentScreen(pixiCanvas, layout, showPanel, t, command => props.send(command))
const render3d = computed(() => props.active && show3d.value)
const { state: threeState } = useBedside3d(threeCanvas, render3d, bedsideView)

defineExpose<StageApi>({
  start: (spec, channels, intervalMs, view) => pixi.start(spec, channels, intervalMs, view),
  pushFrame: frame => pixi.pushFrame(frame),
  setView: view => pixi.setView(view),
  stop: () => pixi.stop(),
  fit: () => pixi.fit()
})
</script>

<template>
  <div>
    <div class="grid gap-2 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-testid="vent-stage">
      <div class="relative">
        <canvas
          ref="pixiCanvas"
          class="block w-full touch-none rounded-lg bg-[#070b14]"
          :class="pixiAspect"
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
        />
      </div>
      <div v-show="show3d || showExam" class="flex flex-col gap-2">
        <div
          v-show="show3d"
          class="relative overflow-hidden rounded-lg bg-slate-200"
          :class="wide ? 'aspect-[4/3]' : 'aspect-[6/5]'"
        >
          <canvas
            ref="threeCanvas"
            class="block h-full w-full"
            role="img"
            :aria-label="t('ベッドサイドの 3D(仮の場面)')"
            data-testid="vent-three"
          />
          <div v-if="wide" class="absolute top-2 left-2 flex gap-1" role="group">
            <button
              v-for="item in VIEWS"
              :key="item.id"
              type="button"
              class="rounded-md px-2 py-1 text-xs font-bold"
              :class="
                wideView === item.id ? 'bg-teal-700 text-white' : 'bg-white/80 text-slate-700'
              "
              :aria-pressed="wideView === item.id"
              @click="wideView = item.id"
            >
              {{ t(item.label) }}
            </button>
          </div>
          <p
            v-if="threeState === 'lost' || threeState === 'failed'"
            class="absolute inset-0 grid place-items-center bg-white/70 p-4 text-center text-sm text-slate-700"
          >
            {{
              threeState === 'lost'
                ? t('3D の表示が止まりました。戻るのを待っています。')
                : t('3D を始められませんでした。')
            }}
          </p>
        </div>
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
