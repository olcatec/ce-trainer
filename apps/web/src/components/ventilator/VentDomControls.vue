<script setup lang="ts">
/**
 * 呼吸器の操作パネルの、キャンバスの外の操作(キーボード・読み上げ・自動テスト用)。ふだんは見えず、フォーカスが入ると出る。
 * キャンバスと同じ操作パネルの状態(PanelModel)を通して操作するので、どちらで操作しても同じになる
 * (ペースメーカーの PacemakerDomControls と同じ考え方)。区画は キャンバスと同じ「設定」「アラーム」「操作」。
 * 消音と酸素 100 % はキャンバスでは呼吸器の画面の右上なので、ここでも区画の外にいつも置く。
 * アラームの区画は、キャンバスのバーと同じく種類ごとに「今の値・上限・下限」を 1 行の文にし、その後に上限と下限のボタンを置く
 * (alarmBars.ts)。PC はキャンバスでホールド・P0.1 をいつも出すので、ここでも区画によらず出す(holdsAlways)
 */
import { computed } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import { alarmBars, type AlarmBar } from '@/sim/ventilator/screen/alarmBars'
import { displayUnit, fieldLabel, formatField, optionLabel } from '@/sim/ventilator/screen/fields'
import type { PanelModel, PanelSection } from '@/sim/ventilator/screen/panelModel'
import type { HoldKind } from '@/sim/ventilator/screen/panelRunner'
import type { View } from '@/sim/ventilator/types'

const props = defineProps<{
  panel: PanelModel | null
  /** 状態が変わるたびに増える数(描き直しの合図) */
  version: number
  view: View | null
  /** ホールド・P0.1 を区画によらず出す(PC) */
  holdsAlways?: boolean
}>()

const t = useT()
const SECTIONS: { id: PanelSection; label: MessageKey }[] = [
  { id: 'settings', label: '設定' },
  { id: 'alarms', label: 'アラーム' },
  { id: 'actions', label: '操作' }
]
const HOLDS: { id: HoldKind; label: MessageKey }[] = [
  { id: 'insp_hold', label: '吸気ホールド' },
  { id: 'exp_hold', label: '呼気ホールド' }
]

const state = computed(() => {
  void props.version
  const panel = props.panel
  if (!panel) return null
  const items = panel.items()
  const nppvType = String(
    panel.items('settings').find(item => item.spec.field === 'nppv_type')?.value ?? ''
  )
  const bars = panel.section === 'alarms' ? alarmBars(items, props.view) : []
  return { panel, items, bars, selected: panel.selectedItem(), nppvType }
})

const showHolds = computed(() => props.holdsAlways || state.value?.panel.section === 'actions')

/** バーの 1 行の文(今の値・上限・下限・外れているか) */
function barText(bar: AlarmBar): string {
  const value = (item: AlarmBar['high'], raw: number | null) => {
    if (!item || raw === null) return '--'
    const spec = item.spec
    const text =
      spec.kind === 'number' ? formatField({ ...spec, zero_off: false }, raw, t) : String(raw)
    return `${text} ${bar.unit}`
  }
  const limit = (item: AlarmBar['high']) =>
    item && item.value !== undefined ? formatField(item.spec, item.value, t) : '--'
  const sample = bar.high ?? bar.low
  const state =
    bar.outside === 'high'
      ? t('(上限を超えています)')
      : bar.outside === 'low'
        ? t('(下限を下回っています)')
        : ''
  return t('{name}: 今 {value}・上限 {high}・下限 {low}{state}', {
    name: bar.label ? t(bar.label) : bar.key,
    value: bar.hidden ? '***' : value(sample, bar.current),
    high: limit(bar.high),
    low: limit(bar.low),
    state
  })
}

function itemText(field: string, value: number | string | undefined): string {
  const s = state.value
  const item = s?.items.find(i => i.spec.field === field)
  if (!s || !item) return ''
  const unit = displayUnit(item.spec).unit
  const text = value === undefined ? '--' : formatField(item.spec, value, t)
  return `${fieldLabel(field, t, s.nppvType)} ${text}${unit && value !== undefined ? ` ${unit}` : ''}`
}

function onRange(event: Event): void {
  props.panel?.setValue(Number((event.target as HTMLInputElement).value))
}

function hold(kind: HoldKind, pressed: boolean): void {
  void props.panel?.hold(kind, pressed)
}
</script>

<template>
  <div
    v-if="state"
    class="sr-only mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white p-2 text-sm focus-within:not-sr-only"
    role="group"
    :aria-label="t('呼吸器の操作パネル(キーボード・読み上げ用)')"
    data-testid="vent-dom-controls"
  >
    <button
      v-for="section in SECTIONS"
      :key="section.id"
      type="button"
      :aria-pressed="state.panel.section === section.id"
      :data-testid="`vent-dom-section-${section.id}`"
      @click="state.panel.setSection(section.id)"
    >
      {{ t(section.label) }}
    </button>
    <template v-if="state.panel.section === 'alarms'">
      <template v-for="bar in state.bars" :key="bar.key">
        <span :data-testid="`vent-dom-bar-${bar.key}`">{{ barText(bar) }}</span>
        <template v-for="(item, i) in [bar.low, bar.high]" :key="i">
          <button
            v-if="item"
            type="button"
            :aria-pressed="state.panel.selected === item.spec.field"
            :data-testid="`vent-dom-item-${item.spec.field}`"
            @click="state.panel.select(item.spec.field)"
          >
            {{ itemText(item.spec.field, item.value) }}{{ item.pending ? ` (${t('未確定')})` : '' }}
          </button>
        </template>
      </template>
    </template>
    <template v-else>
      <button
        v-for="item in state.items"
        :key="item.spec.field"
        type="button"
        :aria-pressed="state.panel.selected === item.spec.field"
        :data-testid="`vent-dom-item-${item.spec.field}`"
        @click="state.panel.select(item.spec.field)"
      >
        {{ itemText(item.spec.field, item.value) }}{{ item.pending ? ` (${t('未確定')})` : '' }}
      </button>
    </template>
    <template v-if="state.selected">
      <template v-if="state.selected.spec.kind === 'number'">
        <button type="button" data-testid="vent-dom-minus" @click="state.panel.bump(-1)">−</button>
        <input
          type="range"
          :min="state.selected.spec.min"
          :max="state.selected.spec.max"
          :step="state.selected.spec.step"
          :value="state.selected.value ?? state.selected.spec.min"
          :aria-label="fieldLabel(state.selected.spec.field, t, state.nppvType)"
          :aria-valuetext="itemText(state.selected.spec.field, state.selected.value)"
          data-testid="vent-dom-range"
          @input="onRange"
        />
        <button type="button" data-testid="vent-dom-plus" @click="state.panel.bump(1)">+</button>
      </template>
      <template v-else>
        <button
          v-for="option in state.selected.spec.options"
          :key="option"
          type="button"
          :aria-pressed="state.selected.value === option"
          :data-testid="`vent-dom-option-${option}`"
          @click="state.panel.setValue(option)"
        >
          {{ optionLabel(state.selected.spec.field, option, t) }}
        </button>
      </template>
    </template>
    <template v-if="state.panel.section !== 'actions'">
      <button type="button" data-testid="vent-dom-confirm" @click="state.panel.confirm()">
        {{ t('確定') }}
      </button>
      <button type="button" data-testid="vent-dom-cancel" @click="state.panel.cancel()">
        {{ t('取消') }}
      </button>
    </template>
    <template v-if="showHolds">
      <button
        v-for="item in HOLDS"
        :key="item.id"
        type="button"
        :aria-pressed="state.panel.holding === item.id"
        :data-testid="`vent-dom-${item.id}`"
        @pointerdown="hold(item.id, true)"
        @pointerup="hold(item.id, false)"
        @pointerleave="hold(item.id, false)"
        @pointercancel="hold(item.id, false)"
        @blur="hold(item.id, false)"
        @keydown.space.prevent="!$event.repeat && hold(item.id, true)"
        @keyup.space.prevent="hold(item.id, false)"
        @keydown.enter.prevent="!$event.repeat && hold(item.id, true)"
        @keyup.enter.prevent="hold(item.id, false)"
      >
        {{ t(item.label) }}{{ t('(押している間)') }}
      </button>
      <button type="button" data-testid="vent-dom-p01" @click="state.panel.measureP01()">
        {{ t('P0.1') }}
      </button>
    </template>
    <button type="button" data-testid="vent-dom-silence" @click="state.panel.silence()">
      {{ t('消音 2 分') }}
    </button>
    <button
      type="button"
      :aria-pressed="view?.o2_boost_left_ms !== null && view?.o2_boost_left_ms !== undefined"
      data-testid="vent-dom-o2"
      @click="state.panel.o2Boost(view?.o2_boost_left_ms === null)"
    >
      {{ t('酸素 100 % 2 分') }}
    </button>
    <p role="status" aria-live="polite" data-testid="vent-dom-message">
      {{
        state.panel.error
          ? t('受け付けられませんでした: {reason}(設定は元のままです)', {
              reason: state.panel.error
            })
          : ''
      }}
    </p>
  </div>
</template>
