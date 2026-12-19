<script setup lang="ts">
/**
 * バーチャルペースメーカーの縦画面の「設定」(2026-12-19 オーナー決定: 機器の設定をその場で変える)。
 * モード・レート・出力・感度・AV/PV ディレイ・不応期・モードスイッチ・レート応答を、動かすとすぐ機器に送る
 * (実機のプログラマの「送信」は省く。閾値テスト・波高テストは横向きのプログラマで行う)。
 * 範囲と刻みはプログラマの設定の画面と同じ表(settingRanges.ts)
 */
import { computed, onBeforeUnmount, reactive, watch } from 'vue'
import LabSlider from '@/components/cath/lab/LabSlider.vue'
import { useT, type MessageKey } from '@/i18n'
import { formatMillivolts, formatPulseWidth, formatVolts } from '@/sim/pacemaker/format'
import { MODES, SINGLE_CHAMBER_MODES, isDual } from '@/sim/pacemaker/modes'
import { SETTING_RANGES, type RangedSetting } from '@/sim/pacemaker/settingRanges'
import { DEVICE_KEYS, type DeviceValues } from '@/sim/pacemaker/explore/device'
import type { Mode, Settings, SettingsChange } from '@/sim/pacemaker/types'

const props = defineProps<{
  settings: Settings
  hasALead: boolean
}>()
const emit = defineEmits<{ program: [change: SettingsChange] }>()

const t = useT()

/** 画面で動かしている値(止まったら、機器の値と違う項目だけを送る) */
const draft = reactive({} as DeviceValues)
let _timer: ReturnType<typeof setTimeout> | null = null
/**
 * 送ったが、まだ機器の値に映っていない項目と送った時刻。映るまでは、送る前に出ていた古い値で上書きしない
 * (受け付けられなかったときに戻せるよう、少し待ったら諦める)
 */
let _sent: { values: Partial<DeviceValues>; at: number } | null = null
const _SENT_WAIT_MS = 1500

function _copy(settings: Settings): void {
  for (const key of DEVICE_KEYS) (draft as Record<string, unknown>)[key] = settings[key]
}
_copy(props.settings)
watch(
  () => props.settings,
  settings => {
    // 動かしている間は機器の値で上書きしない
    if (_timer) return
    if (_sent) {
      const values = _sent.values
      const pending = Object.keys(values).filter(
        key => values[key as keyof DeviceValues] !== settings[key as keyof DeviceValues]
      )
      if (pending.length > 0 && performance.now() - _sent.at < _SENT_WAIT_MS) {
        _copy(settings)
        Object.assign(draft, values)
        return
      }
      _sent = null
    }
    _copy(settings)
  }
)

/** 機器の値と違う項目を送る */
function _flush(): void {
  if (_timer) clearTimeout(_timer)
  _timer = null
  const change: Partial<DeviceValues> = {}
  for (const name of DEVICE_KEYS)
    if (draft[name] !== props.settings[name])
      (change as Record<string, unknown>)[name] = draft[name]
  if (Object.keys(change).length === 0) return
  _sent = { values: { ..._sent?.values, ...change }, at: performance.now() }
  emit('program', change)
}

function set<K extends keyof DeviceValues>(key: K, value: DeviceValues[K]): void {
  draft[key] = value
  if (_timer) clearTimeout(_timer)
  _timer = setTimeout(_flush, 250)
}

// 動かしてすぐタブを替えた・横にしたときも、送ってから外す
onBeforeUnmount(() => {
  if (_timer) _flush()
})

const modes = computed<readonly Mode[]>(() => (props.hasALead ? MODES : SINGLE_CHAMBER_MODES))
const dual = computed(() => isDual(draft.mode))

interface Slider {
  key: RangedSetting & keyof DeviceValues
  label: MessageKey
  format: (value: number) => string
  /** 心房リードがあるときだけ・2 腔のモードのときだけ */
  atrial?: boolean
  dualOnly?: boolean
}

const perMinute = (value: number) => t('{value} /分', { value })
const millis = (value: number) => `${value} ms`

const SECTIONS: { title: MessageKey; sliders: Slider[] }[] = [
  {
    title: 'モードとレート',
    sliders: [
      { key: 'lower_rate_bpm', label: '下限レート', format: perMinute },
      {
        key: 'upper_rate_bpm',
        label: '上限トラッキングレート',
        format: perMinute,
        atrial: true,
        dualOnly: true
      }
    ]
  },
  {
    title: '出力と感度',
    sliders: [
      { key: 'a_amplitude_cv', label: '心房 出力', format: formatVolts, atrial: true },
      { key: 'a_pulse_width_us', label: '心房 パルス幅', format: formatPulseWidth, atrial: true },
      { key: 'a_sensitivity_uv', label: '心房 感度', format: formatMillivolts, atrial: true },
      { key: 'v_amplitude_cv', label: '心室 出力', format: formatVolts },
      { key: 'v_pulse_width_us', label: '心室 パルス幅', format: formatPulseWidth },
      { key: 'v_sensitivity_uv', label: '心室 感度', format: formatMillivolts }
    ]
  },
  {
    title: 'AV ディレイと不応期',
    sliders: [
      {
        key: 'av_delay_ms',
        label: 'AV ディレイ(心房ペース後)',
        format: millis,
        atrial: true,
        dualOnly: true
      },
      {
        key: 'pv_delay_ms',
        label: 'PV ディレイ(心房センス後)',
        format: millis,
        atrial: true,
        dualOnly: true
      },
      { key: 'pvarp_ms', label: 'PVARP', format: millis, atrial: true, dualOnly: true },
      { key: 'vrp_ms', label: '心室不応期(VRP)', format: millis }
    ]
  }
]

const shown = (slider: Slider) =>
  (!slider.atrial || props.hasALead) && (!slider.dualOnly || dual.value)

const pressed = 'border-teal-600 bg-teal-50 font-bold text-teal-900'
const idle = 'border-slate-300 text-slate-700 hover:border-teal-500'
</script>

<template>
  <div class="space-y-5 text-sm" data-testid="vpm-device">
    <p class="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
      {{
        t(
          '動かすとすぐ機器に送ります(実機では「送信」で反映します)。閾値テスト・波高テストは、画面を横向きにしたプログラマで行えます。'
        )
      }}
    </p>
    <section class="space-y-1.5">
      <h2 class="font-bold text-slate-900">{{ t('モード') }}</h2>
      <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('モード')">
        <button
          v-for="mode in modes"
          :key="mode"
          type="button"
          :aria-pressed="draft.mode === mode"
          :class="['rounded-lg border px-3 py-1 text-xs', draft.mode === mode ? pressed : idle]"
          :data-testid="`vpm-mode-${mode}`"
          @click="set('mode', mode)"
        >
          {{ mode }}
        </button>
      </div>
    </section>
    <section v-for="section in SECTIONS" :key="section.title" class="space-y-1.5">
      <h2 class="font-bold text-slate-900">{{ t(section.title) }}</h2>
      <template v-for="slider in section.sliders" :key="slider.key">
        <LabSlider
          v-if="shown(slider)"
          :model-value="draft[slider.key]"
          :label="t(slider.label)"
          :min="SETTING_RANGES[slider.key][0]"
          :max="SETTING_RANGES[slider.key][1]"
          :step="SETTING_RANGES[slider.key][2]"
          :display="slider.format(draft[slider.key])"
          :data-testid="`vpm-device-${slider.key}`"
          @update:model-value="value => set(slider.key, value)"
        />
      </template>
    </section>
    <section class="space-y-1.5">
      <h2 class="font-bold text-slate-900">{{ t('機能') }}</h2>
      <div
        v-for="item in [
          ...(hasALead
            ? [{ key: 'mode_switch' as const, label: 'オートモードスイッチ' as const }]
            : []),
          { key: 'rate_response' as const, label: 'レート応答' as const }
        ]"
        :key="item.key"
        class="flex items-center justify-between gap-2"
      >
        <span class="text-slate-700">{{ t(item.label) }}</span>
        <div class="flex gap-1.5" role="group" :aria-label="t(item.label)">
          <button
            v-for="on in [false, true]"
            :key="String(on)"
            type="button"
            :aria-pressed="draft[item.key] === on"
            :class="[
              'rounded-lg border px-3 py-1 text-xs',
              draft[item.key] === on ? pressed : idle
            ]"
            :data-testid="`vpm-device-${item.key}-${on ? 'on' : 'off'}`"
            @click="set(item.key, on)"
          >
            {{ on ? t('オン') : t('オフ') }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
