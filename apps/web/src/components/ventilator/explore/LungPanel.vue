<script setup lang="ts">
import { computed, ref } from 'vue'
import { useT } from '@/i18n'
import {
  LUNG_GROUPS,
  LUNG_PRESETS,
  STANDARD,
  isEdited,
  selectLung,
  type LungPreset,
  type LungSelection
} from '@/sim/ventilator/explore/presets'

const selection = defineModel<LungSelection>({ required: true })
const t = useT()
const edit = ref(false)
const edited = computed(() => isEdited(selection.value))
const preset = computed(() => selection.value.preset)
const lung = computed(() => selection.value.lung)
const fields = computed(() =>
  lung.value.kind === 'test'
    ? [
        {
          key: 'compliance',
          label: t('コンプライアンス'),
          value: lung.value.compliance,
          min: 10,
          max: 80,
          step: 5,
          unit: 'mL/cmH₂O'
        },
        {
          key: 'resistance',
          label: t('気道抵抗'),
          value: lung.value.resistance,
          min: 5,
          max: 50,
          step: 1,
          unit: 'cmH₂O/(L/s)'
        }
      ]
    : [
        {
          key: 'chest',
          label: t('胸壁コンプライアンス'),
          value: lung.value.chest,
          min: 100,
          max: 250,
          step: 5,
          unit: 'mL/cmH₂O'
        },
        {
          key: 'rin',
          label: t('吸気の気道抵抗'),
          value: lung.value.rin,
          min: 1,
          max: 40,
          step: 1,
          unit: 'cmH₂O/(L/s)'
        },
        {
          key: 'rex',
          label: t('呼気の気道抵抗'),
          value: lung.value.rex,
          min: 1,
          max: 50,
          step: 1,
          unit: 'cmH₂O/(L/s)'
        }
      ]
)

function choosePreset(item: LungPreset): void {
  // 選択済みの肺をもう一度押しても、経過時間・波形・自発呼吸の経過を失わない。
  if (item.id !== preset.value.id || edited.value) selection.value = selectLung(item)
}

function reset(): void {
  choosePreset(STANDARD)
  edit.value = false
}

function toggleEffort(): void {
  const current = lung.value
  if (current.kind === 'clinical')
    selection.value = { preset: preset.value, lung: { ...current, effort: !current.effort } }
}

function choose(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  const item = LUNG_PRESETS.find(p => p.id === target.value)
  if (item) choosePreset(item)
}

function adjust(key: string, event: Event): void {
  if (!(event.target instanceof HTMLInputElement) || !event.target.validity.valid) return
  const value = event.target.valueAsNumber
  if (!Number.isFinite(value)) return
  selection.value = { preset: preset.value, lung: { ...lung.value, [key]: value } }
}
</script>

<template>
  <section
    class="rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm sm:p-5"
    data-testid="lung-panel"
  >
    <div class="flex items-center justify-between gap-2">
      <h2 class="shrink-0 font-bold text-slate-900 sm:text-base">{{ t('肺の状態') }}</h2>
      <select
        :value="preset.id"
        :aria-label="t('肺の状態')"
        data-testid="lung-quick"
        class="min-h-11 min-w-0 flex-1 rounded-lg border border-sim-700 bg-sim-50 px-1 text-base font-semibold text-sim-900 lg:hidden"
        @change="choose"
      >
        <optgroup v-for="group in LUNG_GROUPS" :key="group" :label="t(group)">
          <option
            v-for="item in LUNG_PRESETS.filter(p => p.group === group)"
            :key="item.id"
            :value="item.id"
          >
            {{ t(item.label) }}
          </option>
        </optgroup>
      </select>
      <button
        type="button"
        class="shrink-0 rounded-lg border border-slate-300 px-2 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
        data-testid="lung-reset"
        @click="reset"
      >
        {{ t('標準に戻す') }}
      </button>
    </div>
    <div class="mt-2 rounded-xl bg-sim-50 px-3 py-2.5 text-sim-950">
      <div class="flex flex-wrap items-center gap-2" aria-live="polite">
        <strong class="hidden text-base lg:block" data-testid="lung-current">{{
          t(preset.label)
        }}</strong>
        <span
          v-if="edited"
          class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900"
          data-testid="lung-edited"
          >{{ t('値を変更中') }}</span
        >
      </div>
      <p class="mt-1 min-h-10 text-[13px] leading-5">
        {{
          edited ? t('変更した値で波形を再計算します。元の例と見比べましょう。') : t(preset.note)
        }}
      </p>
    </div>
    <label
      v-if="lung.kind === 'clinical'"
      class="mt-2 flex min-h-10 cursor-pointer items-center gap-2 px-1 font-semibold text-slate-800"
    >
      <input
        type="checkbox"
        :checked="!!lung.effort"
        data-testid="lung-effort"
        class="size-5 accent-sim-700"
        @change="toggleEffort"
      />
      {{ t('自発呼吸を加える') }}
    </label>
    <div class="mt-3 flex rounded-lg bg-slate-100 p-1 font-bold">
      <button
        v-for="item in [false, true]"
        :key="String(item)"
        type="button"
        class="min-h-10 flex-1 rounded-md"
        :class="edit === item ? 'bg-white text-sim-800 shadow-sm' : 'text-slate-600'"
        :aria-pressed="edit === item"
        :data-testid="item ? 'lung-detail' : 'lung-presets'"
        @click="edit = item"
      >
        {{ item ? t('値を調整') : t('プリセット') }}
      </button>
    </div>
    <div v-if="!edit" class="mt-3 space-y-3">
      <div v-for="group in LUNG_GROUPS" :key="group" role="group" :aria-label="t(group)">
        <h3 class="mb-1.5 text-xs font-bold text-slate-600">{{ t(group) }}</h3>
        <div class="grid grid-cols-2 gap-1.5">
          <button
            v-for="item in LUNG_PRESETS.filter(p => p.group === group)"
            :key="item.id"
            type="button"
            :aria-pressed="item.id === preset.id"
            :data-testid="'lung-preset-' + item.id"
            :class="
              item.id === preset.id
                ? 'border-sim-700 bg-sim-700 font-bold text-white'
                : 'border-slate-300 text-slate-800 hover:border-sim-600 hover:bg-sim-50'
            "
            class="min-h-11 rounded-lg border px-1.5 py-1.5 text-[13px] leading-snug"
            @click="choosePreset(item)"
          >
            {{ t(item.label) }}
          </button>
        </div>
      </div>
      <dl class="space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-600">
        <div
          v-for="field in fields"
          :key="field.key"
          class="flex flex-wrap items-baseline justify-between gap-1"
        >
          <dt>{{ field.label }}</dt>
          <dd>
            <b class="text-sm text-slate-900">{{ field.value }}</b> {{ field.unit }}
          </dd>
        </div>
      </dl>
    </div>
    <div v-else class="mt-4 space-y-5">
      <label v-for="field in fields" :key="field.key" class="block">
        <span class="flex flex-wrap items-baseline justify-between gap-1">
          <span class="font-bold text-slate-800">{{ field.label }}</span>
          <span class="text-xs text-slate-700"
            ><b class="text-base text-sim-800 tabular-nums">{{ field.value }}</b>
            {{ field.unit }}</span
          >
        </span>
        <input
          type="range"
          :aria-label="field.label"
          :min="field.min"
          :max="field.max"
          :step="field.step"
          :value="field.value"
          :data-testid="'lung-' + field.key"
          class="mt-1 h-7 w-full accent-sim-700"
          @input="adjust(field.key, $event)"
        />
      </label>
      <p v-if="lung.kind === 'clinical'" class="text-xs leading-relaxed text-slate-600">
        {{ t('肺の圧–量曲線と呼気流量制限は、選んだ病態の設定を保ちます。') }}
      </p>
      <button
        type="button"
        data-testid="lung-restore"
        class="w-full rounded-lg border border-sim-700 px-3 py-2.5 font-bold text-sim-800 disabled:border-slate-200 disabled:text-slate-400"
        :disabled="!edited"
        @click="choosePreset(preset)"
      >
        {{ t('選んだ状態の値に戻す') }}
      </button>
    </div>
  </section>
</template>
