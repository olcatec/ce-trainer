<script setup lang="ts">
/**
 * 病室・患者・回路点検の視点で、鳴っているアラームを 3D の上にバッジで出す(2026-12-16 オーナー指示)。
 * 液晶の文字は遠くて読めないので、アラームだけはここで読めるようにする。押すと、そのアラームを出している画面へ移る。
 * 色は呼吸器の画面と同じ(高 = 赤・中 = 黄・低 = 青緑)で、形の印と文でも分ける
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { ALARM_LABEL } from '@/sim/ventilator/screen/format'
import type { AlarmStatus, View } from '@/sim/ventilator/types'
import type { VentTab } from '@/components/ventilator/stage'

const props = defineProps<{ view: View | null }>()
const emit = defineEmits<{ open: [tab: VentTab] }>()
const t = useT()

const _ORDER = { high: 0, medium: 1, low: 2 } as const
/** 生体情報モニタが出すアラーム(ほかは呼吸器) */
const _MONITOR = /^(hr|abp|spo2)_/

const badges = computed(() =>
  [...(props.view?.alarm_status ?? [])]
    .sort((a, b) => _ORDER[a.priority] - _ORDER[b.priority])
    .map((status: AlarmStatus) => {
      const key = ALARM_LABEL[status.alarm]
      const tab: VentTab = _MONITOR.test(status.alarm) ? 'monitor' : 'control'
      return { ...status, label: key ? t(key) : status.alarm, tab }
    })
)
const TONE = {
  high: 'bg-red-600 text-white',
  medium: 'bg-yellow-400 text-ink-950',
  low: 'bg-cyan-400 text-ink-950'
} as const
const MARK = { high: '!!!', medium: '!!', low: '!' } as const
</script>

<template>
  <div
    v-if="badges.length"
    class="pointer-events-none absolute inset-x-0 top-2 z-10 flex flex-wrap justify-center gap-1.5 px-2 lg:top-19"
    role="status"
    data-testid="vent-alarm-badges"
  >
    <button
      v-for="badge in badges"
      :key="badge.alarm"
      type="button"
      class="pointer-events-auto flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-bold shadow-md"
      :class="[TONE[badge.priority], badge.priority === 'high' ? 'motion-safe:animate-pulse' : '']"
      :data-testid="`vent-alarm-badge-${badge.alarm}`"
      :aria-label="t('{label}(押すとその画面へ)', { label: badge.label })"
      @click="emit('open', badge.tab)"
    >
      <span class="font-num text-xs font-black" aria-hidden="true">{{ MARK[badge.priority] }}</span>
      {{ badge.label }}
    </button>
  </div>
</template>
