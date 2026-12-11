<script setup lang="ts">
/**
 * 調整の画面の、冠動脈の木の指定(優位の型・蛇行・人ごとのばらつき・種)と、区域の番号の重ね描き。
 * 木はコアが論文の計測値(Dodge 1988・1992)から作る
 */
import type { Dominance, TreeSpec } from '@/sim/cath/coronaryCore'
import LabSlider from './LabSlider.vue'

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
        :model-value="spec.variation_pct"
        label="人ごとのばらつき"
        :min="0"
        :max="100"
        :step="1"
        @update:model-value="patch({ variation_pct: $event })"
      />
    </div>
  </section>
</template>
