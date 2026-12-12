<script setup lang="ts">
/**
 * 調整の画面の、病変(1 つ)の指定: 区域・狭窄度・内腔の形・石灰化・血栓(TIMI)・解離(NHLBI・SCAD)・CTO。
 * 繊維性・脂質性のプラークは造影では見分けられないので、形で選ぶ(中身は症例の解説で教える。2026-12-12 オーナー決定)
 */
import { computed } from 'vue'
import { SEGMENT_LABELS, type TreeSpec } from '@/sim/cath/coronaryCore'
import type { CtoSpec, Dissection, LesionSpec } from '@/sim/cath/lesionSpec'
import {
  CALCIFICATIONS,
  collateralRoute,
  DISSECTIONS,
  MORPHOLOGIES,
  NEW_LESION,
  normalizeLesion,
  SEVERITIES,
  THROMBI,
  type CollateralRoute
} from '@/sim/cath/lab/lesionControls'
import LabSlider from './LabSlider.vue'

const spec = defineModel<TreeSpec>('spec', { required: true })
/** 反対側の冠動脈にも同時に造影するか(CTO だけ) */
const dual = defineModel<boolean>('dual', { required: true })

const lesion = computed(() => spec.value.lesions[0] ?? null)
const cto = computed(() => lesion.value?.cto ?? null)
const route = computed<CollateralRoute>(() => cto.value?.collaterals[0]?.kind ?? 'none')

function patchLesion(change: Partial<LesionSpec>): void {
  const next = { ...(lesion.value ?? NEW_LESION), ...change }
  if (next.severity_pct === 0) {
    spec.value = { ...spec.value, lesions: [] }
    dual.value = false
    return
  }
  const made = normalizeLesion(next, change)
  // 区域を変えたら、側副血行路の道もその区域のものにする
  const first = made.cto?.collaterals[0]
  if (made.cto && first && 'segment' in change) {
    const { kind, werner_cc, rentrop } = first
    const again = collateralRoute(kind, made.segment, spec.value.dominance, werner_cc, rentrop)
    made.cto = { ...made.cto, collaterals: [again] }
  }
  if (made.kind !== 'cto') dual.value = false
  spec.value = { ...spec.value, lesions: [made] }
}

function patchCto(change: Partial<CtoSpec>, nextRoute: CollateralRoute = route.value): void {
  const current = cto.value
  if (!current || !lesion.value) return
  const previous = current.collaterals[0]
  const collaterals =
    nextRoute === 'none'
      ? []
      : [
          collateralRoute(
            nextRoute,
            lesion.value.segment,
            spec.value.dominance,
            previous?.werner_cc ?? 1,
            previous?.rentrop ?? 3
          )
        ]
  patchLesion({ cto: { ...current, collaterals, ...change } })
}

function patchCollateral(change: { werner_cc?: number; rentrop?: number }): void {
  const first = cto.value?.collaterals[0]
  if (!first) return
  patchCto({ collaterals: [{ ...first, ...change }] })
}

const selectClass = 'rounded-lg border border-slate-300 px-2 py-1.5'
const value = (event: Event) => (event.target as HTMLSelectElement).value
</script>

<template>
  <section data-testid="cath-lab-lesion">
    <h2 class="text-sm font-bold">病変</h2>
    <div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <select
        :value="lesion?.segment ?? '7'"
        :class="selectClass"
        aria-label="病変の区域"
        @change="patchLesion({ segment: value($event) })"
      >
        <option v-for="label in SEGMENT_LABELS.slice(1)" :key="label" :value="label">
          #{{ label }}
        </option>
      </select>
      <select
        :value="lesion?.severity_pct ?? 0"
        :class="selectClass"
        aria-label="狭窄度"
        data-testid="cath-lab-severity"
        @change="patchLesion({ severity_pct: Number(value($event)) })"
      >
        <option v-for="item in SEVERITIES" :key="item" :value="item">
          {{ item === 0 ? 'なし' : `${item} %` }}
        </option>
      </select>
      <select
        v-if="lesion?.severity_pct === 100"
        :value="lesion.kind"
        :class="selectClass"
        aria-label="閉塞の種類"
        data-testid="cath-lab-occlusion"
        @change="patchLesion({ kind: value($event) as LesionSpec['kind'] })"
      >
        <option value="acute_occlusion">急性の閉塞</option>
        <option value="cto">CTO(慢性完全閉塞)</option>
      </select>
    </div>
    <div v-if="lesion" class="mt-2 grid grid-cols-2 gap-2 text-xs">
      <label class="flex flex-col gap-1">
        内腔の形
        <select
          :value="lesion.morphology ?? 'smooth'"
          :class="selectClass"
          data-testid="cath-lab-morphology"
          @change="patchLesion({ morphology: value($event) as LesionSpec['morphology'] })"
        >
          <option v-for="item in MORPHOLOGIES" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="flex flex-col gap-1">
        石灰化
        <select
          :value="cto ? cto.calcification : (lesion.calcification ?? 'none')"
          :class="selectClass"
          data-testid="cath-lab-calcification"
          @change="
            cto
              ? patchCto({ calcification: value($event) as CtoSpec['calcification'] })
              : patchLesion({ calcification: value($event) as LesionSpec['calcification'] })
          "
        >
          <option v-for="item in CALCIFICATIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label v-if="!cto" class="flex flex-col gap-1">
        血栓(TIMI)
        <select
          :value="lesion.thrombus ?? 0"
          :class="selectClass"
          data-testid="cath-lab-thrombus"
          @change="patchLesion({ thrombus: Number(value($event)) })"
        >
          <option v-for="item in THROMBI" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label v-if="!cto" class="flex flex-col gap-1">
        解離
        <select
          :value="lesion.dissection ?? ''"
          :class="selectClass"
          data-testid="cath-lab-dissection"
          @change="patchLesion({ dissection: (value($event) || undefined) as Dissection })"
        >
          <option v-for="item in DISSECTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </label>
    </div>
    <div v-if="cto" class="mt-2 grid grid-cols-2 gap-2 text-xs" data-testid="cath-lab-cto">
      <label class="flex flex-col gap-1">
        断端
        <select
          :value="cto.stump"
          :class="selectClass"
          @change="patchCto({ stump: value($event) as CtoSpec['stump'] })"
        >
          <option value="tapered">先細り</option>
          <option value="blunt">鈍</option>
        </select>
      </label>
      <label class="flex flex-col gap-1">
        側副血行路
        <select
          :value="route"
          :class="selectClass"
          data-testid="cath-lab-collateral"
          @change="patchCto({}, value($event) as CollateralRoute)"
        >
          <option value="none">なし</option>
          <option value="septal">中隔</option>
          <option value="epicardial">心外膜</option>
        </select>
      </label>
      <label v-if="route !== 'none'" class="flex flex-col gap-1">
        Werner の CC
        <select
          :value="cto.collaterals[0]!.werner_cc"
          :class="selectClass"
          @change="patchCollateral({ werner_cc: Number(value($event)) })"
        >
          <option v-for="cc in [0, 1, 2]" :key="cc" :value="cc">CC{{ cc }}</option>
        </select>
      </label>
      <label v-if="route !== 'none'" class="flex flex-col gap-1">
        Rentrop
        <select
          :value="cto.collaterals[0]!.rentrop"
          :class="selectClass"
          @change="patchCollateral({ rentrop: Number(value($event)) })"
        >
          <option v-for="grade in [0, 1, 2, 3]" :key="grade" :value="grade">{{ grade }}</option>
        </select>
      </label>
      <label class="col-span-2 flex items-center gap-1.5">
        <input v-model="dual" type="checkbox" class="accent-teal-700" data-testid="cath-lab-dual" />
        両側同時の造影(反対側にもカテーテルをかけて注入する)
      </label>
      <p v-if="route !== 'none'" class="col-span-2 text-slate-500">
        供血は #{{ cto.collaterals[0]!.donor }} → 受けるのは #{{ cto.collaterals[0]!.recipient }}。
        反対側からの側副血行路は、反対側の造影(両側同時か、カテーテルのかけ替え)で写る
      </p>
    </div>
    <div v-if="lesion" class="mt-2 space-y-1.5">
      <LabSlider
        v-if="cto"
        :model-value="cto.bridging"
        label="ブリッジ側副(本)"
        :min="0"
        :max="6"
        :step="1"
        @update:model-value="patchCto({ bridging: $event })"
      />
      <LabSlider
        :model-value="lesion.position_pct"
        label="病変の位置(区域の中)"
        :min="0"
        :max="100"
        :step="1"
        unit=" %"
        @update:model-value="patchLesion({ position_pct: $event })"
      />
      <LabSlider
        :model-value="lesion.length_dmm / 10"
        label="病変の長さ"
        :min="3"
        :max="40"
        :step="1"
        unit=" mm"
        @update:model-value="patchLesion({ length_dmm: $event * 10 })"
      />
      <LabSlider
        :model-value="lesion.eccentricity_pct"
        label="偏心"
        :min="0"
        :max="100"
        :step="1"
        unit=" %"
        @update:model-value="patchLesion({ eccentricity_pct: $event })"
      />
    </div>
  </section>
</template>
