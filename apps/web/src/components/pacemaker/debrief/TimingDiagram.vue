<script setup lang="ts">
/**
 * タイミングの図(二腔のモード): 心房の拍を 0 として、AV ディレイ・心室の拍の後の VRP・PVARP・PVAB・
 * 上限レート(次の心室の拍がいちばん早く来られるところ)・下限レート(次の心房の刺激)を 1 周期で並べる(自前の SVG)
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import type { DeviceTiming } from '@/sim/pacemaker/scenarioDoc'

const props = defineProps<{ device: DeviceTiming }>()

/** 書いていない項目は、コアと同じ既定の値(crates/sim-pacemaker/src/scenario.rs の nominal)で描く */
const NOMINAL = {
  av_delay_ms: 180,
  pv_delay_ms: 150,
  pvarp_ms: 250,
  pvab_ms: 100,
  upper_rate_bpm: 130
} as const
const device = computed(() => ({ ...NOMINAL, ...props.device }))
const t = useT()

const W = 640
const LEFT = 92
const ROW = 26

const _av = computed(() => device.value.av_delay_ms ?? 0)
const _lri = computed(() => Math.round(60_000 / device.value.lower_rate_bpm))
const _uri = computed(() =>
  device.value.upper_rate_bpm ? Math.round(60_000 / device.value.upper_rate_bpm) : null
)
/** 図の右端(ms): 次の心房の刺激と、上限レートの線が入るまで */
const _span = computed(
  () => Math.ceil((Math.max(_lri.value, _av.value + (_uri.value ?? 0)) + 80) / 200) * 200
)
const _x = (ms: number) => LEFT + ((W - LEFT - 12) * ms) / _span.value

interface Bar {
  label: string
  from: number
  to: number
  tone: string
}
const _bars = computed<Bar[]>(() => {
  const av = _av.value
  const bars: Bar[] = [{ label: t('AV ディレイ'), from: 0, to: av, tone: 'fill-teal-500' }]
  if (device.value.vrp_ms)
    bars.push({ label: 'VRP', from: av, to: av + device.value.vrp_ms, tone: 'fill-slate-400' })
  if (device.value.pvarp_ms)
    bars.push({ label: 'PVARP', from: av, to: av + device.value.pvarp_ms, tone: 'fill-indigo-400' })
  if (device.value.pvab_ms)
    bars.push({ label: 'PVAB', from: av, to: av + device.value.pvab_ms, tone: 'fill-indigo-700' })
  return bars
})
const _ticks = computed(() => {
  const ticks: number[] = []
  for (let ms = 0; ms <= _span.value; ms += 200) ticks.push(ms)
  return ticks
})
/** 上限レートの札の段の高さ(札があるときだけ。心室の段の下に置き、帯をその分下げる) */
const LABEL_ROW = 16
const _labelRow = computed(() => (_uri.value === null ? 0 : LABEL_ROW))
const _height = computed(() => 56 + _labelRow.value + _bars.value.length * ROW + 34)

/** 文字の幅の目安(図の単位。半角は字の大きさの 0.6 倍・全角は 1 倍) */
const _textWidth = (text: string, size: number) =>
  [...text].reduce((sum, char) => sum + (char.charCodeAt(0) < 0x100 ? 0.6 : 1) * size, 0)
/**
 * 上限レートの線の札。心室の段の下の専用の段に出し、右に入らなければ線の左に寄せる
 * (心室の段の右に置くと右端で切れ、左に寄せると「VP / VS」に重なっていた。2026-12-22)
 */
const _uriLabel = computed(() => {
  const uri = _uri.value
  if (uri === null) return null
  const text = t('これより早く VP しない(上限レート {value} /分)', {
    value: device.value.upper_rate_bpm ?? 0
  })
  const x = _x(_av.value + uri)
  // 目安の幅に 1 割の余裕を見る
  const fitsRight = x + 4 + _textWidth(text, 10) * 1.1 <= W - 2
  return { text, x: fitsRight ? x + 4 : x - 4, anchor: fitsRight ? 'start' : 'end' }
})
</script>

<template>
  <figure class="rounded-xl border border-slate-200 bg-white p-3">
    <figcaption class="text-sm font-bold text-slate-800">
      {{ t('タイミング(1 周期)') }}
      <span class="ml-1 text-xs font-normal text-slate-500">{{ device.mode }}</span>
    </figcaption>
    <svg
      :viewBox="`0 0 ${W} ${_height}`"
      class="mt-1 w-full"
      role="img"
      :aria-label="t('タイミング(1 周期)')"
    >
      <!-- 時間の目盛り -->
      <g v-for="ms in _ticks" :key="ms">
        <line :x1="_x(ms)" :x2="_x(ms)" y1="20" :y2="_height - 24" class="stroke-slate-100" />
        <text :x="_x(ms)" :y="_height - 10" text-anchor="middle" class="fill-slate-400 text-[10px]">
          {{ ms }}
        </text>
      </g>
      <text :x="LEFT - 14" :y="_height - 10" text-anchor="end" class="fill-slate-400 text-[10px]">
        ms
      </text>
      <!-- 心房・心室の拍 -->
      <text x="8" y="34" class="fill-slate-700 text-[11px] font-bold">{{ t('心房') }}</text>
      <line :x1="_x(0)" :x2="_x(0)" y1="22" y2="42" stroke-width="3" class="stroke-amber-500" />
      <text :x="_x(0) + 4" y="34" class="fill-amber-700 text-[10px] font-bold">AP / AS</text>
      <line
        :x1="_x(_lri)"
        :x2="_x(_lri)"
        y1="22"
        y2="42"
        stroke-width="3"
        stroke-dasharray="3 2"
        class="stroke-amber-500"
      />
      <text :x="_x(_lri) - 4" y="18" text-anchor="end" class="fill-amber-700 text-[10px]">
        {{ t('次の AP(下限レート {value} /分)', { value: device.lower_rate_bpm }) }}
      </text>
      <text x="8" y="58" class="fill-slate-700 text-[11px] font-bold">{{ t('心室') }}</text>
      <line :x1="_x(_av)" :x2="_x(_av)" y1="46" y2="66" stroke-width="3" class="stroke-rose-500" />
      <text :x="_x(_av) + 4" y="58" class="fill-rose-700 text-[10px] font-bold">VP / VS</text>
      <template v-if="_uri">
        <line
          :x1="_x(_av + _uri)"
          :x2="_x(_av + _uri)"
          y1="46"
          :y2="_height - 24"
          stroke-width="1.5"
          stroke-dasharray="4 3"
          class="stroke-rose-400"
        />
        <text
          v-if="_uriLabel"
          :x="_uriLabel.x"
          y="80"
          :text-anchor="_uriLabel.anchor"
          class="fill-rose-700 text-[10px]"
        >
          {{ _uriLabel.text }}
        </text>
      </template>
      <!-- 帯 -->
      <g
        v-for="(bar, index) in _bars"
        :key="bar.label"
        :transform="`translate(0 ${72 + _labelRow + index * ROW})`"
      >
        <text x="8" y="13" class="fill-slate-700 text-[11px]">{{ bar.label }}</text>
        <rect
          :x="_x(bar.from)"
          y="2"
          :width="Math.max(2, _x(bar.to) - _x(bar.from))"
          height="14"
          rx="3"
          :class="bar.tone"
        />
        <text :x="_x(bar.to) + 4" y="13" class="fill-slate-600 text-[10px]">
          {{ bar.to - bar.from }} ms
        </text>
      </g>
    </svg>
    <p class="mt-1 text-xs text-slate-500">
      {{
        t('心房の拍を 0 とした 1 周期。心房センスの後は PV ディレイ({value} ms)になる。', {
          value: device.pv_delay_ms ?? _av
        })
      }}
    </p>
  </figure>
</template>
