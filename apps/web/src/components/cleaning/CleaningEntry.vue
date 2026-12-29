<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  mdiChevronLeft,
  mdiChevronRight,
  mdiViewGridOutline,
  mdiHelp,
  mdiLockOutline
} from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CleaningModel from '@/components/cleaning/CleaningModel.vue'
import { categoryOf, progressOf } from '@/sim/cleaning/categories'
import { entry, type Collection } from '@/sim/cleaning/collection'
import { DEVICES, EXTRA, NAMES, type Device } from '@/sim/cleaning/devices'
import { UNITS } from '@/sim/cleaning/units'
import { t } from '@/i18n'
const props = defineProps<{
  book: Collection
  active: Device
  initialUnit: number
  items: Device[]
  canChoose: boolean
  started: boolean
}>()
const emit = defineEmits<{ back: []; open: [id: Device]; start: [id: Device, unit: number] }>()
const unit = ref(props.initialUnit)
const position = computed(() => props.items.indexOf(props.active))
const device = computed(() => entry(props.book, props.active))
const name = computed(() => (device.value.collected ? t(NAMES[props.active]) : t('？？？')))
const group = computed(() => progressOf(props.book, categoryOf(props.active)))
const available = computed(
  () =>
    props.canChoose &&
    (device.value.collected ||
      EXTRA.some(id => id === props.active) ||
      DEVICES.slice(0, 3).includes(props.active))
)
function move(delta: number) {
  const id = props.items[position.value + delta]
  if (id) emit('open', id)
}
watch(
  () => props.active,
  () => {
    unit.value = props.initialUnit
  },
  { flush: 'pre' }
)
</script>
<template>
  <div class="mx-auto max-w-lg">
    <div class="mb-3 flex items-center gap-2 text-sm font-bold text-sim-900">
      <button
        data-testid="shelf-back"
        class="flex min-h-11 items-center gap-1 rounded-xl bg-sim-50 px-3 hover:bg-sim-100"
        @click="emit('back')"
      >
        <SvgIcon :path="mdiViewGridOutline" :size="18" />{{ t('一覧へ') }}
      </button>
      <span class="ml-auto text-xs tabular-nums text-slate-600"
        >{{ position + 1 }} / {{ items.length }}</span
      >
      <button
        v-for="delta in [-1, 1]"
        :key="delta"
        :disabled="!items[position + delta]"
        :aria-label="t(delta === 1 ? '次の機種' : '前の機種')"
        class="grid size-11 place-items-center rounded-full bg-slate-100 disabled:opacity-30"
        @click="move(delta)"
      >
        <SvgIcon :path="delta === 1 ? mdiChevronRight : mdiChevronLeft" :size="24" />
      </button>
    </div>
    <CleaningModel v-if="device.collected" :device="active" :unit="unit" />
    <div
      v-else
      class="flex h-[clamp(11rem,34dvh,21rem)] flex-col items-center justify-center gap-4 rounded-xl bg-linear-to-b from-slate-50 to-slate-200"
    >
      <SvgIcon
        data-testid="unknown-device"
        :path="mdiHelp"
        :size="88"
        class="rounded-full bg-white p-3 text-slate-500 shadow-md ring-1 ring-slate-200"
      />
      <span
        class="inline-flex items-center gap-1 rounded-full bg-ink-800 px-3 py-1.5 text-xs font-bold text-white"
      >
        <SvgIcon :path="mdiLockOutline" :size="16" />{{ t('100%で登録') }}
      </span>
    </div>
    <div aria-live="polite" class="mt-2 flex items-center justify-between gap-2">
      <select
        v-if="UNITS[active]"
        v-model="unit"
        :aria-label="name"
        data-testid="model-unit"
        class="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-bold"
      >
        <option v-for="(label, n) in UNITS[active]" :key="label" :value="n">
          {{ device.collected ? t(label) : t('？？？（{n}）', { n: n + 1 }) }}
        </option>
      </select>
      <h3 v-else class="text-sm font-bold sm:text-base">{{ name }}</h3>
      <span class="shrink-0 text-[10px] text-slate-600">{{
        t('{n}回プレイ', { n: device.plays })
      }}</span>
    </div>
    <dl class="mt-2 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
      <div class="rounded-lg bg-slate-50 p-2">
        <dt>{{ t('最高拭き取り率') }}</dt>
        <dd data-testid="best-rate" class="font-bold text-sim-800">
          {{ (device.rate / 10).toFixed(1) }}%
        </dd>
      </div>
      <div class="rounded-lg bg-amber-50 p-2">
        <dt>{{ t('5面100%の最短タイム') }}</dt>
        <dd data-testid="best-time" class="font-bold text-amber-900">
          {{ device.bestMs ? (device.bestMs / 1000).toFixed(1) + t('秒') : '—' }}
        </dd>
      </div>
    </dl>
    <button
      v-if="available"
      data-testid="clean-selected"
      class="mt-2 w-full rounded-xl bg-sim-700 py-2.5 text-sm font-bold text-white hover:bg-sim-800"
      @click="$emit('start', active, unit)"
    >
      {{ t(started ? '次の清拭に予約' : 'この機器を清拭') }}
    </button>
    <p v-else-if="canChoose" class="mt-2 rounded-lg bg-sim-50 p-2 text-xs text-sim-950">
      {{ t('じっくりモードか返却ラッシュで100%拭くと、図鑑から選べます。') }}
    </p>

    <div
      class="mt-3 flex flex-wrap items-center justify-between gap-1 rounded-xl bg-sim-50 p-3 text-sm text-sim-950"
    >
      <b>{{ t(group.name) }} · {{ group.collected }} / {{ group.total }}</b>
      <strong class="text-sim-800">{{
        group.complete ? t('コンプリート') : t('あと{n}機種', { n: group.missing.length })
      }}</strong>
    </div>
    <p class="mt-3 text-xs leading-relaxed text-slate-700">
      {{
        t(
          'じっくりモードでも返却ラッシュでも、100%で図鑑に登録。図鑑から選ぶと5面すべてに挑戦できます。'
        )
      }}
    </p>
  </div>
</template>
