<script setup lang="ts">
/**
 * 調整の画面の、カテーテル(種類・かける冠動脈・アプローチ・番号)と、注入・カスプへの逆流の値。
 * 造影されるのは、カテーテルをかけた側の冠動脈だけ
 */
import type { CatheterKind, CatheterSpec, RefluxSpec } from '@/sim/cath/aortaCore'
import {
  APPROACHES,
  CATHETER_KINDS,
  CATHETER_SIZES,
  REFLUX_CONTROLS,
  VESSELS
} from '@/sim/cath/lab/labControls'
import LabSlider from './LabSlider.vue'

defineProps<{
  /** いまの形の説明(腕と対側の壁の角度など) */
  note: string
}>()
const catheter = defineModel<CatheterSpec>('catheter', { required: true })
const injection = defineModel<RefluxSpec>('injection', { required: true })

const _allowed = (kind: CatheterKind) => CATHETER_KINDS.find(item => item.value === kind)!.vessels

function setKind(kind: CatheterKind): void {
  const vessels = _allowed(kind)
  const vessel = vessels.includes(catheter.value.vessel) ? catheter.value.vessel : vessels[0]!
  // IL は右腕からのために作られた形
  const approach = kind === 'il' ? 'right_arm' : catheter.value.approach
  catheter.value = { ...catheter.value, kind, vessel, approach }
}

function patch(change: Partial<CatheterSpec>): void {
  catheter.value = { ...catheter.value, ...change }
}

function setInjection(key: keyof RefluxSpec, value: number): void {
  injection.value = { ...injection.value, [key]: value }
}

const SELECT = 'rounded-lg border border-slate-300 px-2 py-1.5 disabled:opacity-40'
</script>

<template>
  <section data-testid="cath-lab-catheter">
    <h2 class="text-sm font-bold">カテーテルと注入</h2>
    <div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <select
        :value="catheter.kind"
        :class="SELECT"
        aria-label="カテーテルの種類"
        data-testid="cath-lab-kind"
        @change="setKind(($event.target as HTMLSelectElement).value as CatheterKind)"
      >
        <option v-for="kind in CATHETER_KINDS" :key="kind.value" :value="kind.value">
          {{ kind.label }}
        </option>
      </select>
      <select
        :value="catheter.vessel"
        :class="SELECT"
        :disabled="_allowed(catheter.kind).length < 2"
        aria-label="かける冠動脈"
        data-testid="cath-lab-vessel"
        @change="
          patch({ vessel: ($event.target as HTMLSelectElement).value as CatheterSpec['vessel'] })
        "
      >
        <option
          v-for="vessel in VESSELS"
          :key="vessel.value"
          :value="vessel.value"
          :disabled="!_allowed(catheter.kind).includes(vessel.value)"
        >
          {{ vessel.label }}
        </option>
      </select>
      <select
        :value="catheter.approach"
        :class="SELECT"
        aria-label="アプローチ"
        data-testid="cath-lab-approach"
        @change="
          patch({
            approach: ($event.target as HTMLSelectElement).value as CatheterSpec['approach']
          })
        "
      >
        <option v-for="approach in APPROACHES" :key="approach.value" :value="approach.value">
          {{ approach.label }}
        </option>
      </select>
      <select
        :value="catheter.size"
        :class="SELECT"
        :disabled="catheter.kind === 'jr'"
        aria-label="番号"
        data-testid="cath-lab-size"
        @change="patch({ size: Number(($event.target as HTMLSelectElement).value) })"
      >
        <option v-for="size in CATHETER_SIZES" :key="size" :value="size">
          {{ size.toFixed(1) }}
        </option>
      </select>
    </div>
    <p class="mt-1 text-xs text-slate-500" data-testid="cath-lab-engagement">{{ note }}</p>
    <div class="mt-2 space-y-1.5">
      <LabSlider
        v-for="control in REFLUX_CONTROLS"
        :key="control.key"
        :model-value="injection[control.key]"
        :label="control.label"
        :min="control.min"
        :max="control.max"
        :step="control.step"
        @update:model-value="setInjection(control.key, $event)"
      />
    </div>
  </section>
</template>
