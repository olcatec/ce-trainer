<script setup lang="ts">
/**
 * 「冠動脈を作って学ぶ」の病変の一覧と、選んだ病変の編集(区域・狭窄度・閉塞の種類・内腔の形・石灰化・血栓・解離・CTO・
 * 位置・長さ・偏心)。組み合わせの規則と側副血行路の道は調整の画面と同じ(lab/lesionControls.ts の normalizeLesion・collateralRoute)。
 * いまの走行に無い区域の病変は灰色にして、効かないことを示す(消さない)
 */
import { mdiClose } from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import LabSlider from '@/components/cath/lab/LabSlider.vue'
import { useT } from '@/i18n'
import { SEGMENT_LABELS, type Dominance } from '@/sim/cath/coronaryCore'
import {
  collateralRoute,
  normalizeLesion,
  SEVERITIES,
  type CollateralRoute
} from '@/sim/cath/lab/lesionControls'
import type { CtoSpec, Dissection, LesionSpec } from '@/sim/cath/lesionSpec'
import { MAX_LESIONS } from '@/sim/cath/explore/state'
import {
  CALCIFICATION_LABELS,
  DISSECTION_LABELS,
  KIND_LABELS,
  MORPHOLOGY_LABELS,
  THROMBUS_LABELS
} from '@/sim/cath/explore/lesionLabels'

const props = defineProps<{
  lesions: LesionSpec[]
  selected: number | null
  /** いまの走行に無い区域の病変(一覧の番号) */
  suspended: number[]
  /** いまの走行にある区域(わからない間は null) */
  present: ReadonlySet<string> | null
  dominance: Dominance
  /** 反対側にも同時に造影するか(CTO があるときだけ出す) */
  dual: boolean
}>()
const emit = defineEmits<{
  select: [index: number]
  remove: [index: number]
  update: [index: number, lesion: LesionSpec]
  dual: [on: boolean]
}>()
const t = useT()

const lesion = computed(() =>
  props.selected === null ? null : (props.lesions[props.selected] ?? null)
)
const cto = computed(() => lesion.value?.cto ?? null)
const route = computed<CollateralRoute>(() => cto.value?.collaterals[0]?.kind ?? 'none')
const hasCto = computed(() =>
  props.lesions.some((l, i) => l.kind === 'cto' && !props.suspended.includes(i))
)
const segments = computed(() =>
  SEGMENT_LABELS.slice(1).filter(
    label => !props.present || props.present.has(label) || label === lesion.value?.segment
  )
)

function patchLesion(change: Partial<LesionSpec>): void {
  const current = lesion.value
  if (!current || props.selected === null) return
  const made = normalizeLesion({ ...current, ...change }, change)
  // 区域を変えたら、側副血行路の道もその区域のものにする
  const first = made.cto?.collaterals[0]
  if (made.cto && first && 'segment' in change) {
    const { kind, werner_cc, rentrop } = first
    const again = collateralRoute(kind, made.segment, props.dominance, werner_cc, rentrop)
    made.cto = { ...made.cto, collaterals: [again] }
  }
  emit('update', props.selected, made)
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
            props.dominance,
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

const summary = (item: LesionSpec) =>
  `#${item.segment} ${item.severity_pct}% ${t(KIND_LABELS[item.kind])}`

const selectClass = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5'
const value = (event: Event) => (event.target as HTMLSelectElement).value
</script>

<template>
  <section class="space-y-3" data-testid="cath-explore-lesions">
    <div class="flex items-baseline justify-between gap-2">
      <h2 class="text-sm font-bold text-slate-800">
        {{ t('病変') }}
        <span class="font-num text-xs font-normal text-slate-500"
          >{{ lesions.length }} / {{ MAX_LESIONS }}</span
        >
      </h2>
      <p class="text-xs text-slate-500">
        {{
          lesions.length >= MAX_LESIONS
            ? t('病変は {count} つまでです。', { count: MAX_LESIONS })
            : t('「病変を置く」で区域を選ぶと、その真ん中に病変を置けます。')
        }}
      </p>
    </div>
    <ul v-if="lesions.length" class="flex flex-wrap gap-1.5">
      <li
        v-for="(item, index) in lesions"
        :key="index"
        :class="[
          'flex items-center rounded-lg border text-xs font-bold',
          index === selected
            ? 'border-yellow-400 bg-yellow-100 text-slate-900'
            : 'border-slate-300 bg-white text-slate-700',
          suspended.includes(index) && 'opacity-50'
        ]"
      >
        <button
          type="button"
          class="font-num px-2 py-1.5"
          :aria-pressed="index === selected"
          :title="suspended.includes(index) ? t('この走行にはない区域です') : undefined"
          :data-testid="`cath-explore-lesion-${index}`"
          @click="emit('select', index)"
        >
          {{ summary(item) }}
        </button>
        <button
          type="button"
          class="rounded-r-lg px-1.5 py-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          :aria-label="t('#{segment} の病変を消す', { segment: item.segment })"
          :data-testid="`cath-explore-remove-${index}`"
          @click="emit('remove', index)"
        >
          <SvgIcon :path="mdiClose" :size="14" />
        </button>
      </li>
    </ul>

    <div
      v-if="lesion && selected !== null"
      class="rounded-xl border border-slate-200 bg-white p-3"
      data-testid="cath-explore-editor"
    >
      <p
        v-if="suspended.includes(selected)"
        class="mb-2 rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-800"
      >
        {{
          t('この走行には #{segment} がないので、この病変は表示していません。', {
            segment: lesion.segment
          })
        }}
      </p>
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <select
          :value="lesion.segment"
          :class="selectClass"
          :aria-label="t('病変の区域')"
          data-testid="cath-explore-segment"
          @change="patchLesion({ segment: value($event) })"
        >
          <option v-for="label in segments" :key="label" :value="label">#{{ label }}</option>
        </select>
        <select
          :value="lesion.severity_pct"
          :class="selectClass"
          :aria-label="t('狭窄度')"
          data-testid="cath-explore-severity"
          @change="patchLesion({ severity_pct: Number(value($event)) })"
        >
          <option v-for="item in SEVERITIES.filter(s => s > 0)" :key="item" :value="item">
            {{ item }} %
          </option>
        </select>
        <select
          v-if="lesion.severity_pct === 100"
          :value="lesion.kind"
          :class="selectClass"
          :aria-label="t('閉塞の種類')"
          data-testid="cath-explore-occlusion"
          @change="patchLesion({ kind: value($event) as LesionSpec['kind'] })"
        >
          <option value="acute_occlusion">{{ t(KIND_LABELS.acute_occlusion) }}</option>
          <option value="cto">{{ t(KIND_LABELS.cto) }}</option>
        </select>
      </div>

      <div class="mt-2 grid grid-cols-2 gap-2 text-xs">
        <label class="flex flex-col gap-1">
          {{ t('内腔の形') }}
          <select
            :value="lesion.morphology ?? 'smooth'"
            :class="selectClass"
            data-testid="cath-explore-morphology"
            @change="patchLesion({ morphology: value($event) as LesionSpec['morphology'] })"
          >
            <option v-for="item in MORPHOLOGY_LABELS" :key="item.value" :value="item.value">
              {{ t(item.label) }}
            </option>
          </select>
        </label>
        <label class="flex flex-col gap-1">
          {{ t('石灰化') }}
          <select
            :value="cto ? cto.calcification : (lesion.calcification ?? 'none')"
            :class="selectClass"
            data-testid="cath-explore-calcification"
            @change="
              cto
                ? patchCto({ calcification: value($event) as CtoSpec['calcification'] })
                : patchLesion({ calcification: value($event) as LesionSpec['calcification'] })
            "
          >
            <option v-for="item in CALCIFICATION_LABELS" :key="item.value" :value="item.value">
              {{ t(item.label) }}
            </option>
          </select>
        </label>
        <label v-if="!cto" class="flex flex-col gap-1">
          {{ t('血栓(TIMI)') }}
          <select
            :value="lesion.thrombus ?? 0"
            :class="selectClass"
            data-testid="cath-explore-thrombus"
            @change="patchLesion({ thrombus: Number(value($event)) })"
          >
            <option v-for="item in THROMBUS_LABELS" :key="item.value" :value="item.value">
              {{ t(item.label) }}
            </option>
          </select>
        </label>
        <label v-if="!cto" class="flex flex-col gap-1">
          {{ t('解離') }}
          <select
            :value="lesion.dissection ?? ''"
            :class="selectClass"
            data-testid="cath-explore-dissection"
            @change="patchLesion({ dissection: (value($event) || undefined) as Dissection })"
          >
            <option v-for="item in DISSECTION_LABELS" :key="item.value" :value="item.value">
              {{ t(item.label) }}
            </option>
          </select>
        </label>
      </div>

      <div v-if="cto" class="mt-2 grid grid-cols-2 gap-2 text-xs" data-testid="cath-explore-cto">
        <label class="flex flex-col gap-1">
          {{ t('断端') }}
          <select
            :value="cto.stump"
            :class="selectClass"
            @change="patchCto({ stump: value($event) as CtoSpec['stump'] })"
          >
            <option value="tapered">{{ t('先細り') }}</option>
            <option value="blunt">{{ t('鈍') }}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1">
          {{ t('側副血行路') }}
          <select
            :value="route"
            :class="selectClass"
            data-testid="cath-explore-collateral"
            @change="patchCto({}, value($event) as CollateralRoute)"
          >
            <option value="none">{{ t('なし') }}</option>
            <option value="septal">{{ t('中隔') }}</option>
            <option value="epicardial">{{ t('心外膜') }}</option>
          </select>
        </label>
        <label v-if="route !== 'none'" class="flex flex-col gap-1">
          {{ t('Werner の CC') }}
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
        <p v-if="route !== 'none'" class="col-span-2 text-slate-500">
          {{
            t(
              '供血は #{donor} → 受けるのは #{recipient}。反対側からの側副血行路は、反対側の造影で写ります。',
              { donor: cto.collaterals[0]!.donor, recipient: cto.collaterals[0]!.recipient }
            )
          }}
        </p>
      </div>

      <div class="mt-3 space-y-1.5">
        <LabSlider
          v-if="cto"
          :model-value="cto.bridging"
          :label="t('ブリッジ側副(本)')"
          :min="0"
          :max="6"
          :step="1"
          @update:model-value="patchCto({ bridging: $event })"
        />
        <LabSlider
          :model-value="lesion.position_pct"
          :label="t('位置(区域の中)')"
          :min="0"
          :max="100"
          :step="1"
          unit=" %"
          @update:model-value="patchLesion({ position_pct: $event })"
        />
        <LabSlider
          :model-value="lesion.length_dmm / 10"
          :label="t('長さ')"
          :min="3"
          :max="40"
          :step="1"
          unit=" mm"
          @update:model-value="patchLesion({ length_dmm: $event * 10 })"
        />
        <LabSlider
          :model-value="lesion.eccentricity_pct"
          :label="t('偏心')"
          :min="0"
          :max="100"
          :step="1"
          unit=" %"
          @update:model-value="patchLesion({ eccentricity_pct: $event })"
        />
      </div>
    </div>

    <label
      v-if="hasCto"
      class="flex items-center gap-1.5 text-xs text-slate-700"
      data-testid="cath-explore-dual"
    >
      <input
        type="checkbox"
        class="accent-teal-700"
        :checked="dual"
        @change="emit('dual', ($event.target as HTMLInputElement).checked)"
      />
      {{ t('両側同時の造影(反対側にもカテーテルをかけて注入する)') }}
    </label>
  </section>
</template>
