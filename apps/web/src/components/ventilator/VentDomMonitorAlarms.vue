<script setup lang="ts">
/**
 * モニタの上下限の窓(HR・ART・SpO2・EtCO2)の、キャンバスの外の操作(キーボード・読み上げ・自動テスト用)。ふだんは見えず、フォーカスが入ると出る。
 * キャンバスでモニタの数値の窓を押したときと同じ状態(MonitorAlarmModel)を通す(monitorAlarmPopup.ts。2026-12-15 オーナー指示)
 */
import { computed } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import { alarmBars, alarmBarText } from '@/sim/ventilator/screen/alarmBars'
import { displayUnit, fieldLabel, formatField } from '@/sim/ventilator/screen/fields'
import { MONITOR_ALARM_KEYS, type MonitorAlarmModel } from '@/sim/ventilator/screen/monitorAlarms'
import type { PanelItem } from '@/sim/ventilator/screen/panelModel'
import type { View } from '@/sim/ventilator/types'

const props = defineProps<{
  panel: MonitorAlarmModel | null
  /** 状態が変わるたびに増える数(描き直しの合図) */
  version: number
  view: View | null
}>()

const t = useT()
const NAME: Record<string, MessageKey> = {
  hr: 'HR',
  abp: 'ART(収縮期)',
  spo2: 'SpO2',
  etco2: 'EtCO2'
}

const state = computed(() => {
  void props.version
  const panel = props.panel
  if (!panel) return null
  const items = panel.items()
  return { panel, bars: alarmBars(items, props.view), selected: panel.selectedItem() }
})

function itemText(item: PanelItem): string {
  const unit = displayUnit(item.spec).unit
  const text = item.value === undefined ? '--' : formatField(item.spec, item.value, t)
  return `${fieldLabel(item.spec.field, t, '')} ${text}${unit && item.value !== undefined ? ` ${unit}` : ''}`
}

function onRange(event: Event): void {
  props.panel?.setValue(Number((event.target as HTMLInputElement).value))
}
</script>

<template>
  <div
    v-if="state"
    class="sr-only mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white p-2 text-sm focus-within:not-sr-only"
    role="group"
    :aria-label="t('モニタの数値を押すと、その項目のアラームの上下限を変えられます')"
    data-testid="vent-dom-monitor-alarms"
  >
    <button
      v-for="key in MONITOR_ALARM_KEYS"
      :key="key"
      type="button"
      :aria-pressed="state.panel.group === key"
      :data-testid="`vent-dom-monitor-open-${key}`"
      @click="state.panel.openGroup(key)"
    >
      {{ t('{name} のアラームを開く', { name: t(NAME[key] ?? 'SpO2') }) }}
    </button>
    <template v-if="state.panel.group">
      <template v-for="bar in state.bars" :key="bar.key">
        <span :data-testid="`vent-dom-monitor-bar-${bar.key}`">{{ alarmBarText(bar, t) }}</span>
        <template v-for="(item, i) in [bar.low, bar.high]" :key="i">
          <button
            v-if="item"
            type="button"
            :aria-pressed="state.panel.selected === item.spec.field"
            :data-testid="`vent-dom-monitor-item-${item.spec.field}`"
            @click="state.panel.select(item.spec.field)"
          >
            {{ itemText(item) }}{{ item.pending ? ` (${t('未確定')})` : '' }}
          </button>
        </template>
      </template>
      <template v-if="state.selected && state.selected.spec.kind === 'number'">
        <button type="button" data-testid="vent-dom-monitor-minus" @click="state.panel.bump(-1)">
          −
        </button>
        <input
          type="range"
          :min="state.selected.spec.min"
          :max="state.selected.spec.max"
          :step="state.selected.spec.step"
          :value="state.selected.value ?? state.selected.spec.min"
          :aria-label="fieldLabel(state.selected.spec.field, t, '')"
          :aria-valuetext="itemText(state.selected)"
          data-testid="vent-dom-monitor-range"
          @input="onRange"
        />
        <button type="button" data-testid="vent-dom-monitor-plus" @click="state.panel.bump(1)">
          +
        </button>
      </template>
      <button type="button" data-testid="vent-dom-monitor-confirm" @click="state.panel.confirm()">
        {{ t('確定') }}
      </button>
      <button type="button" data-testid="vent-dom-monitor-cancel" @click="state.panel.cancel()">
        {{ t('取消') }}
      </button>
      <button type="button" data-testid="vent-dom-monitor-close" @click="state.panel.close()">
        {{ t('閉じる') }}
      </button>
      <p role="status" aria-live="polite" data-testid="vent-dom-monitor-message">
        {{
          state.panel.error
            ? t('受け付けられませんでした: {reason}(設定は元のままです)', {
                reason: state.panel.error
              })
            : ''
        }}
      </p>
    </template>
  </div>
</template>
