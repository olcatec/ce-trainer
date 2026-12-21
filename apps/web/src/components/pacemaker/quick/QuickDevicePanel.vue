<script setup lang="ts">
/**
 * クイック判定の機器の情報: いまの設定・リード抵抗・電池と、リードの測定値の推移。
 * 推移は目安の帯と印を出さない(答えの手がかりになるため。結果の解説では出す)。
 * part: settings はいまの設定だけ・rest はそれ以外だけ(スマホはいまの設定を常に出し、残りを畳む。2026-12-17 オーナー指示)
 */
import { computed } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import { formatMillivolts, formatPulseWidth, formatVolts } from '@/sim/pacemaker/format'
import { isDual, modeLabel } from '@/sim/pacemaker/modes'
import type { DeviceHistory } from '@/sim/pacemaker/scenarioDoc'
import type { View } from '@/sim/pacemaker/types'
import LeadTrends from '../debrief/LeadTrends.vue'

const props = defineProps<{
  view: View | null
  history: DeviceHistory | null
  /** 省くとすべて */
  part?: 'settings' | 'rest'
}>()
const t = useT()

interface Row {
  label: string
  value: string
}

const settings = computed<Row[]>(() => {
  const view = props.view
  if (!view) return []
  const s = view.permanent
  const dual = isDual(s.mode)
  const onOff = (on: boolean) => (on ? t('オン') : t('オフ'))
  const rows: Row[] = [
    { label: t('モード'), value: modeLabel(s.mode, s.rate_response) },
    { label: t('下限レート'), value: t('{value} /分', { value: s.lower_rate_bpm }) }
  ]
  if (dual) {
    rows.push(
      { label: t('上限レート'), value: t('{value} /分', { value: s.upper_rate_bpm }) },
      { label: t('AV ディレイ'), value: `${s.av_delay_ms} ms` },
      { label: t('PV ディレイ'), value: `${s.pv_delay_ms} ms` },
      { label: t('PVARP'), value: `${s.pvarp_ms} ms` },
      { label: t('オートモードスイッチ'), value: onOff(s.mode_switch) }
    )
  }
  rows.push({ label: t('レート応答'), value: onOff(s.rate_response) })
  if (s.vp_min !== 'off') {
    rows.push({
      label: t('心室ペーシング抑制'),
      value: s.vp_min === 'av_search' ? t('AV 延長サーチ') : t('心房優先')
    })
  }
  return rows
})

/** 部屋ごとの出力・感度・リード抵抗 */
const leads = computed(() => {
  const view = props.view
  if (!view) return []
  const s = view.permanent
  const items: { label: MessageKey; output: string; sensitivity: string; impedance: string }[] = []
  if (view.has_a_lead) {
    items.push({
      label: '心房',
      output: `${formatVolts(s.a_amplitude_cv)} / ${formatPulseWidth(s.a_pulse_width_us)}`,
      sensitivity: formatMillivolts(s.a_sensitivity_uv),
      impedance: view.a_impedance_ohm === null ? '—' : `${view.a_impedance_ohm} Ω`
    })
  }
  items.push({
    label: '心室',
    output: `${formatVolts(s.v_amplitude_cv)} / ${formatPulseWidth(s.v_pulse_width_us)}`,
    sensitivity: formatMillivolts(s.v_sensitivity_uv),
    impedance: `${view.v_impedance_ohm} Ω`
  })
  return items
})

const battery = computed(() => {
  const battery = props.history?.battery
  if (!battery) return null
  const status: Record<typeof battery.status, MessageKey> = {
    ok: '良好',
    eri: '交換の目安(ERI)',
    eos: '寿命(EOL)'
  }
  return {
    status: t(status[battery.status]),
    warn: battery.status !== 'ok',
    voltage: formatVolts(battery.voltage_cv),
    magnet: t('{value} /分', { value: battery.magnet_rate_bpm })
  }
})
</script>

<template>
  <div class="space-y-3" :data-testid="part ? `pmq-device-${part}` : 'pmq-device'">
    <div :class="['grid gap-3', part ? '' : 'sm:grid-cols-2']">
      <section
        v-if="part !== 'rest'"
        class="rounded-xl border border-slate-200 p-3"
        data-testid="pmq-settings"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-bold text-slate-800">{{ t('いまの設定') }}</h3>
          <!-- 問題の画面は「設定を変える」のボタンをここに置く(2026-12-21 オーナー指示: 波形のすぐ下に) -->
          <slot name="settings-action" />
        </div>
        <!-- スマホで常に出すときは 2 組ずつ並べて縦を詰める -->
        <dl
          :class="[
            'mt-2 grid gap-x-3 gap-y-1 text-sm',
            part === 'settings' ? 'grid-cols-[auto_1fr_auto_1fr]' : 'grid-cols-[auto_1fr]'
          ]"
        >
          <template v-for="row in settings" :key="row.label">
            <dt class="text-slate-500">{{ row.label }}</dt>
            <dd class="font-num font-medium text-slate-900">{{ row.value }}</dd>
          </template>
        </dl>
        <slot name="settings-below" />
      </section>
      <section v-if="part !== 'settings'" class="space-y-3">
        <div class="rounded-xl border border-slate-200 p-3">
          <h3 class="text-sm font-bold text-slate-800">{{ t('リード') }}</h3>
          <table class="mt-2 w-full text-sm">
            <thead>
              <tr class="text-left text-xs text-slate-500">
                <th class="font-normal"></th>
                <th class="font-normal">{{ t('出力') }}</th>
                <th class="font-normal">{{ t('感度') }}</th>
                <th class="font-normal">{{ t('リード抵抗') }}</th>
              </tr>
            </thead>
            <tbody class="font-num">
              <tr v-for="lead in leads" :key="lead.label">
                <th class="pr-2 text-left font-medium text-slate-600">{{ t(lead.label) }}</th>
                <td>{{ lead.output }}</td>
                <td>{{ lead.sensitivity }}</td>
                <td>{{ lead.impedance }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div
          v-if="battery"
          class="rounded-xl border border-slate-200 p-3"
          data-testid="pmq-battery"
        >
          <h3 class="text-sm font-bold text-slate-800">{{ t('電池') }}</h3>
          <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt class="text-slate-500">{{ t('状態') }}</dt>
            <dd :class="battery.warn ? 'font-bold text-orange-700' : 'font-medium text-slate-900'">
              {{ battery.status }}
            </dd>
            <dt class="text-slate-500">{{ t('電池の電圧') }}</dt>
            <dd class="font-num font-medium text-slate-900">{{ battery.voltage }}</dd>
            <dt class="text-slate-500">{{ t('マグネットレート') }}</dt>
            <dd class="font-num font-medium text-slate-900">{{ battery.magnet }}</dd>
          </dl>
        </div>
      </section>
    </div>
    <LeadTrends
      v-if="part !== 'settings' && history && Object.keys(history.leads).length"
      :leads="history.leads"
      plain
    />
  </div>
</template>
