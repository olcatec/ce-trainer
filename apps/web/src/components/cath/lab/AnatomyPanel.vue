<script setup lang="ts">
/**
 * 調整の画面の、冠動脈の木の指定(優位の型・蛇行・人ごとのばらつき・種)と、区域の番号の重ね描き。病変は LesionPanel。
 * 木はコアが論文の計測値(Dodge 1988・1992)から作る
 */
import type { Dominance, TreeSpec } from '@/sim/cath/coronaryCore'
import LabSlider from './LabSlider.vue'
import type { HeartPose } from '@/sim/cath/heartPose'

const spec = defineModel<TreeSpec>('spec', { required: true })
const showSegments = defineModel<boolean>('showSegments', { required: true })

const DOMINANCES: { value: Dominance; label: string }[] = [
  { value: 'right', label: '右優位' },
  { value: 'balanced', label: 'バランス型' },
  { value: 'left', label: '左優位' }
]

function patch(change: Partial<TreeSpec>): void {
  spec.value = { ...spec.value, ...change }
}

function patchHeart(change: Partial<HeartPose>): void {
  patch({ heart: { ...spec.value.heart, ...change } })
}

/** 心臓の傾きのスライダー(度で見せ、0.1 度で持つ) */
const TILTS = [
  { key: 'frontal_ddeg', label: '心臓の傾き(正面・+ で寝る)' },
  { key: 'axial_ddeg', label: '体の軸のまわり(+ で心尖が左後ろ)' },
  { key: 'roll_ddeg', label: '長軸のまわり(+ で時計回り)' }
] as const
</script>

<template>
  <section data-testid="cath-lab-anatomy">
    <h2 class="text-sm font-bold">冠動脈の木</h2>
    <div class="mt-2 flex flex-wrap items-center gap-3 text-xs">
      <select
        :value="spec.dominance"
        class="rounded-lg border border-slate-300 px-2 py-1.5"
        aria-label="優位の型"
        data-testid="cath-lab-dominance"
        @change="patch({ dominance: ($event.target as HTMLSelectElement).value as Dominance })"
      >
        <option v-for="item in DOMINANCES" :key="item.value" :value="item.value">
          {{ item.label }}
        </option>
      </select>
      <label class="flex items-center gap-1.5">
        種
        <input
          :value="spec.seed"
          type="number"
          min="1"
          class="font-num w-20 rounded-lg border border-slate-300 px-2 py-1"
          @change="patch({ seed: Math.max(1, Number(($event.target as HTMLInputElement).value)) })"
        />
      </label>
      <label class="flex items-center gap-1.5">
        <input v-model="showSegments" type="checkbox" class="accent-teal-700" />
        区域の番号を重ねる
      </label>
    </div>
    <div class="mt-2 space-y-1.5">
      <LabSlider
        :model-value="spec.tortuosity_pct"
        label="蛇行"
        :min="0"
        :max="100"
        :step="1"
        @update:model-value="patch({ tortuosity_pct: $event })"
      />
      <LabSlider
        :model-value="spec.twigs_pct"
        label="細い枝"
        :min="0"
        :max="100"
        :step="1"
        @update:model-value="patch({ twigs_pct: $event })"
      />
      <LabSlider
        :model-value="spec.variation_pct"
        label="人ごとのばらつき"
        :min="0"
        :max="100"
        :step="1"
        @update:model-value="patch({ variation_pct: $event })"
      />
    </div>
    <div class="mt-2 space-y-1.5">
      <LabSlider
        :model-value="spec.heart.size_pct"
        label="心臓の大きさ"
        :min="70"
        :max="140"
        :step="1"
        unit=" %"
        @update:model-value="patchHeart({ size_pct: $event })"
      />
      <LabSlider
        v-for="tilt in TILTS"
        :key="tilt.key"
        :model-value="spec.heart[tilt.key] / 10"
        :label="tilt.label"
        :min="-30"
        :max="30"
        :step="1"
        unit="°"
        @update:model-value="patchHeart({ [tilt.key]: Math.round($event * 10) })"
      />
    </div>
  </section>
</template>
