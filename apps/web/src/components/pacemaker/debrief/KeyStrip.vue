<script setup lang="ts">
/**
 * 注釈つきの決め手の波形(自前の SVG)。同じコアをこの症例で回した記録(Worker の record)の区間を、
 * 実機の画面と同じ段(体表心電図・心房・心室)とマーカーで描き、注釈の所に番号を付ける。文は下に番号順で並べる
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { noteLane, noteTick, type StripSpec } from '@/sim/pacemaker/figures'
import type { SimEvent } from '@/sim/pacemaker/types'

const props = defineProps<{
  spec: StripSpec
  samples: Float32Array
  events: SimEvent[]
  channels: number
  atrialLead: boolean
}>()
const t = useT()

const W = 720
const LEFT = 64
const LANE = 64
const MARKS = 34

const _start = computed(() => Math.round(props.spec.start_s * 1000))
const _end = computed(() => _start.value + Math.round(props.spec.length_s * 1000))
const _lanes = computed(() => [
  { key: 'ecg' as const, index: 0, label: t('体表心電図'), scaleMv: 2, tone: 'stroke-emerald-600' },
  ...(props.atrialLead
    ? [{ key: 'a' as const, index: 1, label: t('心房'), scaleMv: 6, tone: 'stroke-sky-700' }]
    : []),
  { key: 'v' as const, index: 2, label: t('心室'), scaleMv: 12, tone: 'stroke-sky-700' }
])
const _height = computed(() => _lanes.value.length * LANE + MARKS + 8)
const _x = (tick: number) =>
  LEFT + ((W - LEFT - 8) * (tick - _start.value)) / (_end.value - _start.value)

/** 1 画素あたりの刻みの中で、いちばん振れの大きい値を使う(細いスパイクを落とさない) */
function _path(index: number, scaleMv: number, mid: number): string {
  const span = _end.value - _start.value
  const px = W - LEFT - 8
  const gain = (LANE * 0.42) / scaleMv
  let d = ''
  for (let x = 0; x < px; x++) {
    const from = _start.value + Math.floor((span * x) / px)
    const to = _start.value + Math.floor((span * (x + 1)) / px)
    let peak = 0
    for (let tick = from; tick < Math.max(to, from + 1); tick++) {
      const value = props.samples[tick * props.channels + index] ?? 0
      if (Math.abs(value) > Math.abs(peak)) peak = value
    }
    const y = mid - Math.max(-scaleMv, Math.min(scaleMv, peak)) * gain
    d += `${x ? 'L' : 'M'}${(LEFT + x).toFixed(1)},${y.toFixed(1)}`
  }
  return d
}

const _markers = computed(() =>
  props.events
    .filter(
      (event): event is Extract<SimEvent, { type: 'pace' | 'sense' }> =>
        (event.type === 'pace' || event.type === 'sense') &&
        event.tick >= _start.value &&
        event.tick < _end.value
    )
    .map(event => ({
      x: _x(event.tick),
      text: `${event.chamber.toUpperCase()}${event.type === 'pace' ? 'P' : event.refractory ? 'R' : 'S'}`,
      row: props.atrialLead && event.chamber === 'a' ? 0 : 1,
      paced: event.type === 'pace'
    }))
)

const _laneMid = (key: 'ecg' | 'a' | 'v') => {
  const index = _lanes.value.findIndex(lane => lane.key === key)
  return (index < 0 ? 0 : index) * LANE + LANE / 2
}
const _notes = computed(() =>
  props.spec.notes.map(note => {
    const tick = noteTick(note, props.events, _start.value, _end.value)
    return { text: note.text, x: tick === null ? null : _x(tick), y: _laneMid(noteLane(note)) }
  })
)
</script>

<template>
  <figure class="rounded-xl border border-slate-200 bg-white p-3">
    <figcaption class="text-sm font-bold text-slate-800">{{ t('決め手の波形') }}</figcaption>
    <div class="mt-1 overflow-x-auto rounded-lg bg-[#0b1220]">
      <svg
        :viewBox="`0 0 ${W} ${_height}`"
        class="min-w-[560px] w-full"
        role="img"
        :aria-label="spec.notes.map((note, index) => `${index + 1}. ${note.text}`).join(' ')"
      >
        <g v-for="(lane, index) in _lanes" :key="lane.key">
          <line
            :x1="LEFT"
            :x2="W - 8"
            :y1="(index + 1) * LANE"
            :y2="(index + 1) * LANE"
            class="stroke-slate-700"
          />
          <text x="8" :y="index * LANE + LANE / 2 + 4" class="fill-slate-400 text-[11px]">
            {{ lane.label }}
          </text>
          <path
            :d="_path(lane.index, lane.scaleMv, index * LANE + LANE / 2)"
            fill="none"
            stroke-width="1.5"
            :class="lane.key === 'ecg' ? 'stroke-emerald-400' : 'stroke-sky-300'"
          />
        </g>
        <g v-for="(marker, index) in _markers" :key="index">
          <text
            :x="marker.x"
            :y="_lanes.length * LANE + 14 + marker.row * 14"
            text-anchor="middle"
            class="text-[11px] font-bold"
            :class="marker.paced ? 'fill-amber-400' : 'fill-slate-200'"
          >
            {{ marker.text }}
          </text>
        </g>
        <g v-for="(note, index) in _notes" :key="`n${index}`">
          <template v-if="note.x !== null">
            <line
              :x1="note.x"
              :x2="note.x"
              y1="4"
              :y2="_lanes.length * LANE"
              stroke-dasharray="3 3"
              class="stroke-orange-400"
            />
            <circle :cx="note.x" :cy="Math.max(12, note.y - 20)" r="9" class="fill-orange-500" />
            <text
              :x="note.x"
              :y="Math.max(12, note.y - 20) + 3.5"
              text-anchor="middle"
              class="fill-white text-[10px] font-bold"
            >
              {{ index + 1 }}
            </text>
          </template>
        </g>
      </svg>
    </div>
    <ol class="mt-2 space-y-1">
      <li
        v-for="(note, index) in _notes"
        :key="index"
        class="flex items-start gap-2 text-sm text-slate-700"
      >
        <span
          class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-orange-500 text-[11px] font-bold text-white"
          >{{ index + 1 }}</span
        >
        <span>{{ note.text }}</span>
      </li>
    </ol>
  </figure>
</template>
