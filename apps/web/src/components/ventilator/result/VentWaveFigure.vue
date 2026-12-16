<script setup lang="ts">
/**
 * 結果の画面の波形の 1 枚(気道内圧・流量・換気量を時間の軸で縦に積む)。呼吸器の画面と同じ地と色にして、
 * 画面を写したように見せる。下にその時のモードと測定値を並べる。目盛りは並べる図どうしで共通(sharedScales)
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { modeLabel } from '@/sim/ventilator/exam'
import { cmH2O } from '@/sim/ventilator/screen/format'
import { VENT_THEME } from '@/sim/ventilator/screen/ventTheme'
import { CAPTURE_WINDOW_MS, type WaveSnapshot } from '@/sim/ventilator/waveCapture'
import type { WaveScale } from '@/sim/ventilator/screen/waveScale'
import { LANES, type Lane, polyline } from './resultWaves'

const props = withDefaults(
  defineProps<{
    snapshot: WaveSnapshot
    scales: Record<Lane, WaveScale>
    /** 小さく添える図(基礎の課題の問いの行)。帯を低くし、値の並びを 1 行にする */
    compact?: boolean
  }>(),
  { compact: false }
)
const t = useT()

const WIDTH = 600
const laneHeight = computed(() => (props.compact ? 44 : 64))
const LABEL_W = 52
const COLORS: Record<Lane, string> = {
  paw: _hex(VENT_THEME.paw),
  flow: _hex(VENT_THEME.flow),
  vol: _hex(VENT_THEME.volume)
}
function _hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`
}

const lanes = computed(() =>
  LANES.map((spec, index) => {
    const scale = props.scales[spec.lane]
    const h = laneHeight.value
    const zero = (scale.high / (scale.high - scale.low)) * h
    return {
      ...spec,
      top: index * (h + 6),
      scale,
      zero,
      color: COLORS[spec.lane],
      points: polyline(
        props.snapshot[spec.lane],
        props.snapshot.intervalMs,
        CAPTURE_WINDOW_MS,
        scale,
        WIDTH - LABEL_W,
        h
      )
    }
  })
)
const height = computed(() => LANES.length * (laneHeight.value + 6) - 6)
/** 1 秒ごとの縦の目盛り */
const seconds = computed(() =>
  Array.from(
    { length: CAPTURE_WINDOW_MS / 1000 - 1 },
    (_, i) => (((i + 1) * 1000) / CAPTURE_WINDOW_MS) * (WIDTH - LABEL_W)
  )
)

const values = computed(() => {
  const s = props.snapshot
  return [
    { label: t('モード'), value: s.mode ? modeLabel(s.mode) : '--' },
    { label: 'Ppeak', value: `${cmH2O(s.peakCcm)} cmH2O` },
    { label: 'PEEP', value: `${cmH2O(s.peepCcm)} cmH2O` },
    { label: 'VTe', value: s.vteMl === null ? '--' : `${Math.round(s.vteMl)} mL` },
    { label: t('呼吸数'), value: s.rateBpm === null ? '--' : `${Math.round(s.rateBpm)} /min` }
  ]
})
</script>

<template>
  <div class="overflow-hidden rounded-lg bg-[#0a1120] text-slate-200">
    <svg
      :viewBox="`0 0 ${WIDTH} ${height}`"
      class="block w-full"
      role="img"
      :aria-label="t('気道内圧・流量・換気量の波形(10 秒)')"
    >
      <g v-for="lane in lanes" :key="lane.lane" :transform="`translate(0 ${lane.top})`">
        <text :x="4" :y="14" :fill="lane.color" font-size="14" font-weight="700">
          {{ lane.label }}
        </text>
        <text :x="4" :y="28" fill="#64748b" font-size="11">{{ lane.unit }}</text>
        <text :x="LABEL_W - 4" :y="11" fill="#64748b" font-size="11" text-anchor="end">
          {{ lane.scale.high }}
        </text>
        <g :transform="`translate(${LABEL_W} 0)`">
          <line
            v-for="x in seconds"
            :key="x"
            :x1="x"
            :x2="x"
            y1="0"
            :y2="laneHeight"
            stroke="#16233a"
            stroke-width="1"
          />
          <line
            x1="0"
            :x2="WIDTH - LABEL_W"
            :y1="lane.zero"
            :y2="lane.zero"
            stroke="#3a4a66"
            stroke-width="1"
          />
          <polyline
            :points="lane.points"
            fill="none"
            :stroke="lane.color"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
        </g>
      </g>
    </svg>
    <dl
      class="font-num flex flex-wrap gap-x-4 gap-y-0.5 border-t border-slate-800 px-3 py-1.5 text-xs tabular-nums"
      :class="compact ? 'gap-x-3' : ''"
    >
      <div v-for="item in values" :key="item.label" class="flex gap-1.5">
        <dt class="text-slate-400">{{ item.label }}</dt>
        <dd class="font-bold text-white">{{ item.value }}</dd>
      </div>
    </dl>
  </div>
</template>
