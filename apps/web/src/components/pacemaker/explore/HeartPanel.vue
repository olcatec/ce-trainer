<script setup lang="ts">
/**
 * バーチャルペースメーカプログラマの心臓のパネル(2026-12-19 オーナー決定)。
 * プリセット(病態・事象)と、心臓(調律・房室伝導・補充調律・室房伝導・不応期)とリードの値を変える。
 * 値を変えると親(VirtualPacemaker)が変わった項目だけをコアへ送り、流れている波形がその場で変わる。
 * 「設定」と同じく、分類の一覧(いまの値の要約と「正常と違う」の印)から 1 画面を開き、「‹ 一覧」か
 * ドロップダウンで移る。縦画面・PC で同じ(2026-12-20 オーナー決定)
 */
import LabSlider from '@/components/cath/lab/LabSlider.vue'
import { useT, type MessageKey } from '@/i18n'
import {
  HEART_RANGES,
  LEAD_RANGES,
  rheobaseFor,
  THRESHOLD_RANGE,
  thresholdCv,
  type AvBlockType,
  type HeartState,
  type LeadState,
  type PvcMode,
  type VirtualState
} from '@/sim/pacemaker/explore/heartState'
import {
  groupDiffers,
  groupSummary,
  panelGroups,
  type PanelGroup
} from '@/sim/pacemaker/explore/panelGroups'
import {
  PRESET_CATEGORIES,
  PRESETS,
  presetState,
  type Preset
} from '@/sim/pacemaker/explore/presets'
import { computed, ref } from 'vue'

const props = defineProps<{
  preset: Preset | undefined
  /** プリセットが変えた機器の設定の説明(無ければ空) */
  deviceNote: string
  /** 心房リードがあるか(無ければ心房リードの分類を出さない) */
  hasALead: boolean
  /** 縦画面: 1 画面をこの高さ(CSS の px)まで広げる。0 か無ければ中身の高さ */
  fillHeight?: number
}>()
const state = defineModel<VirtualState>('state', { required: true })
const emit = defineEmits<{ preset: [id: string] }>()

const t = useT()

/** 開いている分類(null は一覧) */
const open = ref<PanelGroup | null>(null)
const groups = computed(() => panelGroups(props.hasALead))
/** 一覧の行の要約 */
const summary = (group: PanelGroup) =>
  groupSummary(
    group,
    state.value,
    t,
    props.preset ? `${t(props.preset.label)}${edited.value ? t('(値を変えています)') : ''}` : ''
  )

/** 病態と事象。見出しの印の色で分ける(2026-12-20 オーナー指示: 分類で段落を切る) */
const GROUPS: { id: Preset['group']; label: MessageKey; bar: string }[] = [
  { id: 'condition', label: '病態', bar: 'bg-teal-600' },
  { id: 'event', label: '事象', bar: 'bg-amber-500' }
]
const AV_BLOCKS: { id: AvBlockType; label: MessageKey }[] = [
  { id: 'none', label: 'なし' },
  { id: 'wenckebach', label: 'Wenckebach' },
  { id: 'mobitz2', label: 'Mobitz II' },
  { id: 'complete', label: '完全' }
]
/** 心室期外収縮の出方(コアの pvc_every・pvc_percent。エンジン 0.11.0) */
const PVC_MODES: { id: PvcMode; label: MessageKey }[] = [
  { id: 'none', label: 'なし' },
  { id: 'every', label: 'N 拍ごと' },
  { id: 'random', label: 'ランダム' }
]
const RHYTHMS: { id: HeartState['rhythm']; label: MessageKey }[] = [
  { id: 'sinus', label: '洞調律' },
  { id: 'af', label: '心房細動' },
  { id: 'arrest', label: '洞停止' }
]

/** プリセットから値を変えたか */
const edited = computed(
  () => JSON.stringify(presetState(props.preset)) !== JSON.stringify(state.value)
)

/** 心臓の 1 項目を変える(新しいオブジェクトにして、親の watch に伝える) */
function setHeart<K extends keyof HeartState>(key: K, value: HeartState[K]): void {
  state.value = { ...state.value, heart: { ...state.value.heart, [key]: value } }
}

function setLead<K extends keyof LeadState>(chamber: 'a' | 'v', key: K, value: LeadState[K]): void {
  state.value = {
    ...state.value,
    leads: { ...state.value.leads, [chamber]: { ...state.value.leads[chamber], [key]: value } }
  }
}

/** スライダーの v-model(心臓の数値の項目) */
function heartModel(key: keyof typeof HEART_RANGES) {
  return computed({
    get: () => state.value.heart[key],
    set: value => setHeart(key, value)
  })
}

/** µV の項目を mV のスライダーにする */
function leadMv(
  chamber: 'a' | 'v',
  key: 'waveUv' | 'tWaveUv' | 'farFieldUv' | 'crosstalkUv' | 'pvcWaveUv'
) {
  return computed({
    get: () => state.value.leads[chamber][key] / 1000,
    set: value => setLead(chamber, key, Math.round(value * 1000))
  })
}

function leadModel(
  chamber: 'a' | 'v',
  key: 'impedanceOhm' | 'farFieldDelayMs' | 'intermittentPercent'
) {
  return computed({
    get: () => state.value.leads[chamber][key],
    set: value => setLead(chamber, key, value)
  })
}

/** 閾値(V。0.4 ms)。抵抗を変えると、同じ組織でも電圧の閾値が変わる */
function threshold(chamber: 'a' | 'v') {
  return computed({
    get: () => thresholdCv(state.value.leads[chamber]) / 100,
    set: volts =>
      setLead(chamber, 'rheobaseNa', rheobaseFor(volts, state.value.leads[chamber].impedanceOhm))
  })
}

const sinusRate = heartModel('sinusRate')
const activeRate = heartModel('activeRate')
const pauseEvery = heartModel('pauseEvery')
const pauseMs = heartModel('pauseMs')
const avConductionMs = heartModel('avConductionMs')
const blockEvery = heartModel('blockEvery')
const wenckebachIncrementMs = heartModel('wenckebachIncrementMs')
const avNodeErpMs = heartModel('avNodeErpMs')
const escapeRate = heartModel('escapeRate')
const vaConductionMs = heartModel('vaConductionMs')
const aErpMs = heartModel('aErpMs')
const vErpMs = heartModel('vErpMs')
const pvcEvery = heartModel('pvcEvery')
const pvcPercent = heartModel('pvcPercent')
const pvcCouplingMs = heartModel('pvcCouplingMs')
/** 連結期は心室の不応期より長くないと PVC が出ない */
const pvcCouplingMin = computed(() =>
  Math.max(range('pvcCouplingMs')[0], state.value.heart.vErpMs + 10)
)
const pvcEveryDisplay = computed(() =>
  pvcEvery.value === 2 ? t('2 拍(二段脈)') : pvcEvery.value === 3 ? t('3 拍(三段脈)') : undefined
)
const leads = {
  a: {
    threshold: threshold('a'),
    wave: leadMv('a', 'waveUv'),
    farField: leadMv('a', 'farFieldUv'),
    farFieldDelay: leadModel('a', 'farFieldDelayMs'),
    impedance: leadModel('a', 'impedanceOhm'),
    intermittent: leadModel('a', 'intermittentPercent')
  },
  v: {
    threshold: threshold('v'),
    wave: leadMv('v', 'waveUv'),
    tWave: leadMv('v', 'tWaveUv'),
    crosstalk: leadMv('v', 'crosstalkUv'),
    pvcWave: leadMv('v', 'pvcWaveUv'),
    impedance: leadModel('v', 'impedanceOhm'),
    intermittent: leadModel('v', 'intermittentPercent')
  }
}

const range = (key: keyof typeof HEART_RANGES) => HEART_RANGES[key]
const mv = (key: keyof LeadState) => LEAD_RANGES[key].map(value => value / 1000)
const none = (value: number) => (value === 0 ? t('なし') : undefined)

const pressed = 'border-teal-600 bg-teal-50 font-bold text-teal-900'
const idle = 'border-slate-300 text-slate-700 hover:border-teal-500'
</script>

<template>
  <div
    class="text-sm"
    :style="fillHeight ? { minHeight: `${fillHeight}px` } : undefined"
    data-testid="vpm-heart"
  >
    <!-- 分類の一覧。いちばん使うプリセットは、上に目立たせて置く(2026-12-20 オーナー指示)。
         ほかの分類は、いまの値の要約と、正常と違う印 -->
    <div v-if="open === null" class="space-y-3" data-testid="vpm-heart-menu">
      <section
        class="rounded-xl border-2 border-teal-600 bg-teal-50 p-3"
        data-testid="vpm-preset-card"
      >
        <div class="flex items-center gap-2">
          <h2 class="min-w-0 flex-1 font-bold text-teal-900">{{ t('プリセット') }}</h2>
          <button
            type="button"
            :class="['shrink-0 rounded-lg border bg-white px-2.5 py-1 text-xs', idle]"
            data-testid="vpm-reset"
            @click="emit('preset', 'normal')"
          >
            {{ t('初めに戻す') }}
          </button>
        </div>
        <p class="mt-1 text-base font-bold text-slate-900" data-testid="vpm-preset-current">
          {{ preset ? t(preset.label) : t('なし') }}
          <span v-if="preset && edited" class="ml-1 text-xs font-normal text-amber-700">{{
            t('(値を変えています)')
          }}</span>
        </p>
        <button
          type="button"
          class="mt-2 w-full rounded-lg bg-teal-700 px-3 py-2 font-bold text-white hover:bg-teal-800"
          data-testid="vpm-group-preset"
          @click="open = 'preset'"
        >
          {{ t('病態・事象のプリセットを選ぶ') }}
        </button>
      </section>
      <h2 class="text-xs font-bold text-slate-500">{{ t('心臓・リードの値を細かく変える') }}</h2>
      <ul class="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200">
        <li v-for="group in groups.filter(item => item.id !== 'preset')" :key="group.id">
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-teal-50"
            :data-testid="`vpm-group-${group.id}`"
            @click="open = group.id"
          >
            <span class="min-w-0 flex-1">
              <span class="block font-bold text-slate-900">{{ t(group.label) }}</span>
              <span class="block truncate text-xs text-slate-500">{{ summary(group.id) }}</span>
            </span>
            <span
              v-if="groupDiffers(group.id, state)"
              class="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800"
            >
              {{ t('正常と違う') }}
            </span>
            <span aria-hidden="true" class="shrink-0 text-lg text-slate-400">›</span>
          </button>
        </li>
      </ul>
    </div>

    <!-- 選んだ分類だけの 1 画面。「‹ 一覧」かドロップダウンで移る -->
    <div v-else class="space-y-3" data-testid="vpm-heart-page">
      <div class="flex items-center gap-2">
        <button
          type="button"
          :class="['shrink-0 rounded-lg border px-3 py-1.5 text-sm', idle]"
          data-testid="vpm-heart-back"
          @click="open = null"
        >
          {{ t('‹ 一覧') }}
        </button>
        <select
          v-model="open"
          class="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 font-bold text-slate-900"
          :aria-label="t('分類')"
          data-testid="vpm-heart-select"
        >
          <option v-for="group in groups" :key="group.id" :value="group.id">
            {{ t(group.label) }}
          </option>
        </select>
      </div>
      <section v-if="open === 'preset'">
        <!-- 押したプリセットの説明は、一覧の上に出す(下に出すと、長い一覧の外になって気づきにくい) -->
        <div
          v-if="preset"
          class="mb-3 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs leading-relaxed text-slate-700"
          aria-live="polite"
          data-testid="vpm-note"
        >
          <p class="font-bold text-slate-900">
            {{ t(preset.label) }}
            <span v-if="edited" class="ml-1 font-normal text-amber-700">{{
              t('(値を変えています)')
            }}</span>
          </p>
          <p class="mt-1">{{ t(preset.note) }}</p>
          <p v-if="deviceNote" class="mt-1 text-slate-500">{{ deviceNote }}</p>
        </div>
        <div v-for="group in GROUPS" :key="group.id" class="mt-4 first:mt-1">
          <h3
            class="flex items-center gap-2 text-sm font-bold text-slate-900"
            :data-testid="`vpm-preset-group-${group.id}`"
          >
            <span :class="['h-4 w-1 rounded-full', group.bar]" aria-hidden="true" />
            {{ t(group.label) }}
          </h3>
          <div class="mt-1.5 space-y-2">
            <div
              v-for="category in PRESET_CATEGORIES.filter(item => item.group === group.id)"
              :key="category.id"
              class="rounded-xl border border-slate-200 bg-slate-50 p-2.5"
              role="group"
              :aria-label="t(category.label)"
              :data-testid="`vpm-preset-category-${category.id}`"
            >
              <h4 class="text-xs font-bold text-slate-500">{{ t(category.label) }}</h4>
              <div class="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  v-for="item in PRESETS.filter(p => p.category === category.id)"
                  :key="item.id"
                  type="button"
                  :aria-pressed="preset?.id === item.id"
                  :class="[
                    'rounded-lg border bg-white px-2 py-1.5 text-left text-xs leading-snug',
                    preset?.id === item.id ? pressed : idle
                  ]"
                  :data-testid="`vpm-preset-${item.id}`"
                  @click="emit('preset', item.id)"
                >
                  {{ t(item.label) }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section v-else-if="open === 'sinus'" class="space-y-1.5">
        <div class="flex gap-1.5" role="group">
          <button
            v-for="rhythm in RHYTHMS"
            :key="rhythm.id"
            type="button"
            :aria-pressed="state.heart.rhythm === rhythm.id"
            :class="[
              'rounded-lg border px-3 py-1 text-xs',
              state.heart.rhythm === rhythm.id ? pressed : idle
            ]"
            :data-testid="`vpm-rhythm-${rhythm.id}`"
            @click="setHeart('rhythm', rhythm.id)"
          >
            {{ t(rhythm.label) }}
          </button>
        </div>
        <template v-if="state.heart.rhythm === 'sinus'">
          <LabSlider
            v-model="sinusRate"
            :label="t('洞のレート')"
            :min="range('sinusRate')[0]"
            :max="range('sinusRate')[1]"
            :step="1"
            unit=" /分"
            data-testid="vpm-sinus-rate"
          />
          <LabSlider
            v-model="activeRate"
            :label="t('速歩のときのレート')"
            :min="0"
            :max="range('activeRate')[1]"
            :step="1"
            unit=" /分"
            :display="activeRate === 0 ? t('上がらない') : undefined"
          />
          <LabSlider
            v-model="pauseEvery"
            :label="t('洞停止(何拍ごと)')"
            :min="0"
            :max="range('pauseEvery')[1]"
            :step="1"
            :unit="t(' 拍')"
            :display="none(pauseEvery)"
          />
          <LabSlider
            v-if="pauseEvery > 0"
            v-model="pauseMs"
            :label="t('洞停止の長さ')"
            :min="range('pauseMs')[0]"
            :max="range('pauseMs')[1]"
            :step="range('pauseMs')[2]"
            unit=" ms"
          />
        </template>
      </section>
      <section v-else-if="open === 'av'" class="space-y-1.5">
        <div class="flex flex-wrap gap-1.5" role="group">
          <button
            v-for="block in AV_BLOCKS"
            :key="block.id"
            type="button"
            :aria-pressed="state.heart.avBlock === block.id"
            :class="[
              'rounded-lg border px-3 py-1 text-xs',
              state.heart.avBlock === block.id ? pressed : idle
            ]"
            :data-testid="`vpm-block-${block.id}`"
            @click="setHeart('avBlock', block.id)"
          >
            {{ t(block.label) }}
          </button>
        </div>
        <template v-if="state.heart.avBlock !== 'complete'">
          <LabSlider
            v-model="avConductionMs"
            :label="t('房室伝導時間')"
            :min="range('avConductionMs')[0]"
            :max="range('avConductionMs')[1]"
            :step="range('avConductionMs')[2]"
            unit=" ms"
          />
          <LabSlider
            v-if="state.heart.avBlock === 'wenckebach' || state.heart.avBlock === 'mobitz2'"
            v-model="blockEvery"
            :label="t('何拍に 1 拍抜けるか')"
            :min="range('blockEvery')[0]"
            :max="range('blockEvery')[1]"
            :step="1"
            :unit="t(' 拍')"
          />
          <LabSlider
            v-if="state.heart.avBlock === 'wenckebach'"
            v-model="wenckebachIncrementMs"
            :label="t('PR の延び(1 拍ごと)')"
            :min="range('wenckebachIncrementMs')[0]"
            :max="range('wenckebachIncrementMs')[1]"
            :step="range('wenckebachIncrementMs')[2]"
            unit=" ms"
          />
        </template>
        <LabSlider
          v-if="state.heart.rhythm === 'af'"
          v-model="avNodeErpMs"
          :label="t('房室結節の不応期')"
          :min="range('avNodeErpMs')[0]"
          :max="range('avNodeErpMs')[1]"
          :step="range('avNodeErpMs')[2]"
          unit=" ms"
        />
      </section>
      <section v-else-if="open === 'pvc'" class="space-y-1.5">
        <div class="flex flex-wrap gap-1.5" role="group">
          <button
            v-for="mode in PVC_MODES"
            :key="mode.id"
            type="button"
            :aria-pressed="state.heart.pvcMode === mode.id"
            :class="[
              'rounded-lg border px-3 py-1 text-xs',
              state.heart.pvcMode === mode.id ? pressed : idle
            ]"
            :data-testid="`vpm-pvc-mode-${mode.id}`"
            @click="setHeart('pvcMode', mode.id)"
          >
            {{ t(mode.label) }}
          </button>
        </div>
        <template v-if="state.heart.pvcMode !== 'none'">
          <LabSlider
            v-if="state.heart.pvcMode === 'every'"
            v-model="pvcEvery"
            :label="t('何拍に 1 拍が PVC か')"
            :min="range('pvcEvery')[0]"
            :max="range('pvcEvery')[1]"
            :step="1"
            :unit="t(' 拍')"
            :display="pvcEveryDisplay"
            data-testid="vpm-pvc-every"
          />
          <LabSlider
            v-else
            v-model="pvcPercent"
            :label="t('PVC が出る割合')"
            :min="range('pvcPercent')[0]"
            :max="range('pvcPercent')[1]"
            :step="1"
            unit=" %"
            data-testid="vpm-pvc-percent"
          />
          <LabSlider
            v-model="pvcCouplingMs"
            :label="t('連結期')"
            :min="pvcCouplingMin"
            :max="range('pvcCouplingMs')[1]"
            :step="range('pvcCouplingMs')[2]"
            unit=" ms"
            data-testid="vpm-pvc-coupling"
          />
          <p class="text-xs text-slate-500">
            {{
              t(
                '連結期は、先の心室の拍から PVC までの時間です。PVC の R 波の波高は、心室リードの欄で変えられます。'
              )
            }}
          </p>
        </template>
      </section>
      <section v-else-if="open === 'escape'" class="space-y-1.5">
        <LabSlider
          v-model="escapeRate"
          :label="t('補充調律')"
          :min="0"
          :max="range('escapeRate')[1]"
          :step="1"
          unit=" /分"
          :display="none(escapeRate)"
          data-testid="vpm-escape"
        />
        <LabSlider
          v-model="vaConductionMs"
          :label="t('室房伝導')"
          :min="0"
          :max="range('vaConductionMs')[1]"
          :step="range('vaConductionMs')[2]"
          unit=" ms"
          :display="none(vaConductionMs)"
        />
        <LabSlider
          v-model="aErpMs"
          :label="t('心房の不応期')"
          :min="range('aErpMs')[0]"
          :max="range('aErpMs')[1]"
          :step="range('aErpMs')[2]"
          unit=" ms"
        />
        <LabSlider
          v-model="vErpMs"
          :label="t('心室の不応期')"
          :min="range('vErpMs')[0]"
          :max="range('vErpMs')[1]"
          :step="range('vErpMs')[2]"
          unit=" ms"
        />
      </section>
      <section v-else-if="open === 'leadA'" class="space-y-1.5">
        <LabSlider
          v-model="leads.a.threshold.value"
          :label="t('閾値(0.4 ms)')"
          :min="THRESHOLD_RANGE[0]"
          :max="THRESHOLD_RANGE[1]"
          :step="THRESHOLD_RANGE[2]"
          unit=" V"
        />
        <LabSlider
          v-model="leads.a.wave.value"
          :label="t('P 波の波高')"
          :min="mv('waveUv')[0]!"
          :max="mv('waveUv')[1]!"
          :step="0.05"
          unit=" mV"
        />
        <LabSlider
          v-model="leads.a.farField.value"
          :label="t('遠隔 R 波')"
          :min="0"
          :max="mv('farFieldUv')[1]!"
          :step="0.1"
          unit=" mV"
          :display="none(leads.a.farField.value)"
        />
        <LabSlider
          v-if="leads.a.farField.value > 0"
          v-model="leads.a.farFieldDelay.value"
          :label="t('遠隔 R 波を拾うまで')"
          :min="LEAD_RANGES.farFieldDelayMs[0]"
          :max="LEAD_RANGES.farFieldDelayMs[1]"
          :step="LEAD_RANGES.farFieldDelayMs[2]"
          unit=" ms"
        />
        <LabSlider
          v-model="leads.a.impedance.value"
          :label="t('リード抵抗')"
          :min="LEAD_RANGES.impedanceOhm[0]"
          :max="LEAD_RANGES.impedanceOhm[1]"
          :step="LEAD_RANGES.impedanceOhm[2]"
          unit=" Ω"
        />
        <LabSlider
          v-model="leads.a.intermittent.value"
          :label="t('刺激が届かない割合')"
          :min="0"
          :max="100"
          :step="5"
          unit=" %"
        />
      </section>
      <section v-else-if="open === 'leadV'" class="space-y-1.5">
        <LabSlider
          v-model="leads.v.threshold.value"
          :label="t('閾値(0.4 ms)')"
          :min="THRESHOLD_RANGE[0]"
          :max="THRESHOLD_RANGE[1]"
          :step="THRESHOLD_RANGE[2]"
          unit=" V"
          data-testid="vpm-v-threshold"
        />
        <LabSlider
          v-model="leads.v.wave.value"
          :label="t('R 波の波高')"
          :min="mv('waveUv')[0]!"
          :max="mv('waveUv')[1]!"
          :step="0.1"
          unit=" mV"
        />
        <LabSlider
          v-model="leads.v.tWave.value"
          :label="t('T 波')"
          :min="0"
          :max="mv('tWaveUv')[1]!"
          :step="0.1"
          unit=" mV"
          :display="none(leads.v.tWave.value)"
        />
        <LabSlider
          v-model="leads.v.crosstalk.value"
          :label="t('クロストーク')"
          :min="0"
          :max="mv('crosstalkUv')[1]!"
          :step="0.1"
          unit=" mV"
          :display="none(leads.v.crosstalk.value)"
        />
        <LabSlider
          v-model="leads.v.pvcWave.value"
          :label="t('PVC の R 波の波高')"
          :min="0"
          :max="mv('pvcWaveUv')[1]!"
          :step="0.1"
          unit=" mV"
          data-testid="vpm-pvc-wave"
        />
        <LabSlider
          v-model="leads.v.impedance.value"
          :label="t('リード抵抗')"
          :min="LEAD_RANGES.impedanceOhm[0]"
          :max="LEAD_RANGES.impedanceOhm[1]"
          :step="LEAD_RANGES.impedanceOhm[2]"
          unit=" Ω"
        />
        <LabSlider
          v-model="leads.v.intermittent.value"
          :label="t('刺激が届かない割合')"
          :min="0"
          :max="100"
          :step="5"
          unit=" %"
        />
        <p class="text-xs text-slate-500">
          {{
            t(
              '閾値は 0.4 ms のときの電圧です。リード抵抗を上げると、同じ心筋でも閾値の電圧が上がります。'
            )
          }}
        </p>
      </section>
    </div>
  </div>
</template>
