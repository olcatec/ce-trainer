<script setup lang="ts">
/**
 * 調整の画面の、左室の壁運動: 梗塞(責任病変の区域・深さ・時期)と、AHA 17 区域ごとの上書き。
 * 倍率は冠動脈の木(病変の先の血流・側副血行路)から自動で決まる(2026-12-12 オーナー決定)。
 * LVG は作らないので、変化は冠動脈と心臓の影の拍動の大きさで見る
 */
import { computed } from 'vue'
import { SEGMENT_LABELS, type TreeSpec } from '@/sim/cath/coronaryCore'
import { bullseyeCells, wallColor, wallInk } from '@/sim/cath/lab/bullseye'
import {
  EMPTY_WALL,
  LV_SEGMENT_NAMES,
  WALL_MOTIONS,
  wallGrade,
  type InfarctSpec,
  type WallMotion,
  type WallSpec
} from '@/sim/cath/wallSpec'
import LabSlider from './LabSlider.vue'

const spec = defineModel<TreeSpec>('spec', { required: true })
/** いまの木から作った、区域ごとの倍率(コアの値) */
const props = defineProps<{ segments: number[] }>()

const cells = bullseyeCells()
const coronarySegments = SEGMENT_LABELS.filter(label => label !== '')
const NEW_INFARCT: InfarctSpec = {
  segment: '7',
  position_pct: 30,
  transmural_pct: 80,
  phase: 'acute'
}
const selectClass = 'rounded-lg border border-slate-300 px-2 py-1.5'

const wall = computed<WallSpec>(() => spec.value.wall ?? EMPTY_WALL)
const infarct = computed(() => wall.value.infarcts[0] ?? null)

function setWall(next: WallSpec): void {
  spec.value = { ...spec.value, wall: next }
}

function patchInfarct(change: Partial<InfarctSpec> | null): void {
  const infarcts = change === null ? [] : [{ ...(infarct.value ?? NEW_INFARCT), ...change }]
  setWall({ ...wall.value, infarcts })
}

function overrideOf(segment: number): WallMotion | null {
  return wall.value.overrides.find(o => o.lv_segment === segment)?.motion ?? null
}

/** 押すたびに 上書きなし → 正常 → 低収縮 → … → 奇異性収縮 → 上書きなし */
function cycle(segment: number): void {
  const current = overrideOf(segment)
  const index = current ? WALL_MOTIONS.findIndex(m => m.value === current) : -1
  const next = WALL_MOTIONS[index + 1]?.value ?? null
  const rest = wall.value.overrides.filter(o => o.lv_segment !== segment)
  const overrides = next ? [...rest, { lv_segment: segment, motion: next }] : rest
  setWall({ ...wall.value, overrides: overrides.sort((a, b) => a.lv_segment - b.lv_segment) })
}

function factor(segment: number): number {
  return props.segments[segment - 1] ?? 1
}

function title(segment: number): string {
  const m = factor(segment)
  const set = overrideOf(segment)
  const label = WALL_MOTIONS.find(item => item.value === set)?.label
  return `${segment} ${LV_SEGMENT_NAMES[segment - 1]}: ${m.toFixed(2)}(${wallGrade(m)})${label ? ` 上書き: ${label}` : ''}`
}

function value(event: Event): string {
  return (event.target as HTMLSelectElement).value
}
</script>

<template>
  <section data-testid="cath-lab-wall">
    <h2 class="text-sm font-bold">左室の壁運動</h2>
    <p class="mt-1 text-xs text-slate-500">
      病変の先の血流・側副血行路から自動で決まる。区域を押すと上書きを切り替える(冠動脈と心臓の影の拍動で見る)
    </p>
    <div class="mt-2 flex items-start gap-3">
      <svg
        viewBox="-104 -104 208 208"
        class="h-40 w-40 shrink-0"
        role="img"
        aria-label="左室の AHA 17 区域の収縮の倍率"
      >
        <g
          v-for="cell in cells"
          :key="cell.segment"
          class="cursor-pointer"
          @click="cycle(cell.segment)"
        >
          <title>{{ title(cell.segment) }}</title>
          <path
            :d="cell.path"
            :fill="wallColor(factor(cell.segment))"
            stroke="#ffffff"
            :stroke-width="overrideOf(cell.segment) ? 4 : 2"
            :data-testid="`cath-lab-wall-${cell.segment}`"
          />
          <text
            :x="cell.label[0]"
            :y="cell.label[1]"
            text-anchor="middle"
            dominant-baseline="middle"
            pointer-events="none"
            font-size="11"
            :fill="wallInk(factor(cell.segment))"
            :font-weight="overrideOf(cell.segment) ? 700 : 400"
          >
            {{ (Math.round(factor(cell.segment) * 10) / 10 + 0).toFixed(1) }}
          </text>
        </g>
        <text x="0" y="-108" text-anchor="middle" font-size="9" fill="#64748b">前壁</text>
      </svg>
      <ul class="space-y-0.5 text-[11px] text-slate-600">
        <li>1 以上 過収縮</li>
        <li>0.85〜 正常</li>
        <li>0.45〜 低収縮</li>
        <li>0.15〜 高度の低収縮</li>
        <li>0 前後 無収縮</li>
        <li>マイナス 奇異性収縮</li>
        <li class="pt-1">左が中隔・右が側壁・下が下壁。太い縁は上書き</li>
      </ul>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <label class="flex items-center gap-1.5">
        <input
          type="checkbox"
          class="accent-teal-700"
          :checked="infarct !== null"
          data-testid="cath-lab-infarct"
          @change="patchInfarct(($event.target as HTMLInputElement).checked ? {} : null)"
        />
        心筋梗塞
      </label>
      <template v-if="infarct">
        <label class="flex items-center gap-1">
          責任病変 #
          <select
            :value="infarct.segment"
            :class="selectClass"
            data-testid="cath-lab-infarct-segment"
            @change="patchInfarct({ segment: value($event) })"
          >
            <option v-for="label in coronarySegments" :key="label" :value="label">
              {{ label }}
            </option>
          </select>
        </label>
        <select
          :value="infarct.phase"
          :class="selectClass"
          data-testid="cath-lab-infarct-phase"
          @change="patchInfarct({ phase: value($event) as InfarctSpec['phase'] })"
        >
          <option value="acute">急性期</option>
          <option value="chronic">慢性期</option>
        </select>
      </template>
      <button
        v-if="wall.overrides.length"
        type="button"
        class="rounded-lg border border-slate-300 px-2 py-1.5"
        @click="setWall({ ...wall, overrides: [] })"
      >
        上書きを消す
      </button>
    </div>
    <div v-if="infarct" class="mt-2 space-y-1.5">
      <LabSlider
        :model-value="infarct.position_pct"
        label="梗塞の始まり(区域の中)"
        :min="0"
        :max="100"
        :step="1"
        unit=" %"
        @update:model-value="patchInfarct({ position_pct: $event })"
      />
      <LabSlider
        :model-value="infarct.transmural_pct"
        label="梗塞の深さ(壁の厚さ)"
        :min="0"
        :max="100"
        :step="5"
        unit=" %"
        @update:model-value="patchInfarct({ transmural_pct: $event })"
      />
    </div>
  </section>
</template>
