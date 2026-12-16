<script setup lang="ts">
/**
 * 点検の区画(HTML)。3D の印と同じ場所を、押しやすい大きさのボタンでも並べる(スマホ・キーボード・読み上げ)。
 * 選ぶ → 「点検する」→ 結果(異常かは inspection.ts の判断)→ 異常なら「直す」→ 結果。
 * ほかの点検・直すが進んでいる間は押せない(コアは同時に 1 つ)。結果の一覧は文でも出す
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { formatRemaining } from '@/sim/ventilator/exam'
import {
  bedsideEntries,
  runningAction,
  siteActions,
  siteStage,
  type InspectResult,
  type SiteStage
} from '@/sim/ventilator/bedside/inspection'
import type { Site, View } from '@/sim/ventilator/types'
import { entryText, inspectText, SITE_LABELS, STAGE_LABELS } from './bedsideFormat'

const props = defineProps<{ view: View | null; skipping: boolean }>()
const emit = defineEmits<{ inspect: [site: Site]; fix: [site: Site] }>()
const selected = defineModel<Site | null>('selected', { required: true })

const _STAGE_CLASS: Record<SiteStage, string> = {
  unchecked: 'border-teal-600 bg-white text-slate-800',
  inspecting: 'border-amber-500 bg-amber-50 text-amber-900',
  fixing: 'border-amber-500 bg-amber-50 text-amber-900',
  normal: 'border-slate-300 bg-slate-50 text-slate-600',
  abnormal: 'border-red-600 bg-red-50 text-red-800',
  fixed: 'border-green-600 bg-green-50 text-green-800',
  unchanged: 'border-slate-300 bg-slate-50 text-slate-600'
}

const t = useT()

const sites = computed(() => props.view?.inspect_sites ?? [])
const entries = computed(() => bedsideEntries(props.view))
const running = computed(() => runningAction(props.view))
const left = computed(() => {
  const view = props.view
  return view?.bedside ? formatRemaining(view.bedside.done_tick - view.tick) : null
})
const stage = computed(() => (selected.value ? siteStage(props.view, selected.value) : null))
const actions = computed(() =>
  selected.value && !props.skipping
    ? siteActions(props.view, selected.value)
    : { inspect: false, fix: false }
)
const lastInspect = computed<InspectResult | null>(() => {
  const site = selected.value
  const found = entries.value.filter(
    (entry): entry is InspectResult => entry.type === 'inspect' && entry.site === site
  )
  return found.at(-1) ?? null
})

function stageOf(site: Site): SiteStage {
  return siteStage(props.view, site)
}
</script>

<template>
  <section class="rounded-lg border border-slate-200 bg-white p-2" data-testid="vent-bedside">
    <h3 class="text-sm font-bold text-slate-800">{{ t('点検') }}</h3>
    <p class="text-xs text-slate-600">
      {{ t('3D の輪か、下の場所を押して選びます。点検すると時間が進みます。') }}
    </p>
    <div v-if="sites.length === 0" class="mt-1 text-sm text-slate-600">
      {{ t('この症例で点検できる場所はありません。') }}
    </div>
    <div
      class="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3"
      role="group"
      :aria-label="t('点検する場所')"
    >
      <button
        v-for="site in sites"
        :key="site"
        type="button"
        class="min-h-11 rounded-md border-2 px-2 py-1 text-left text-xs leading-tight font-bold"
        :class="[_STAGE_CLASS[stageOf(site)], selected === site ? 'ring-2 ring-orange-500' : '']"
        :aria-pressed="selected === site"
        :data-testid="`vent-site-${site}`"
        @click="selected = selected === site ? null : site"
      >
        {{ t(SITE_LABELS[site]) }}
        <span class="block font-normal">{{ t(STAGE_LABELS[stageOf(site)]) }}</span>
      </button>
    </div>
    <div
      v-if="selected"
      class="mt-2 rounded-md bg-slate-50 p-2 text-sm"
      data-testid="vent-site-detail"
      aria-live="polite"
    >
      <p class="font-bold text-slate-800">{{ t(SITE_LABELS[selected]) }}</p>
      <p v-if="running && left" class="text-amber-800" data-testid="vent-bedside-wait">
        {{
          running.kind === 'inspect'
            ? t('点検中: 結果まで {time}', { time: left })
            : t('直している: 終わるまで {time}', { time: left })
        }}
      </p>
      <p
        v-else-if="lastInspect && stage !== 'unchecked'"
        :class="stage === 'abnormal' ? 'font-bold text-red-700' : 'text-slate-700'"
        data-testid="vent-site-result"
      >
        {{ inspectText(t, lastInspect) }}
        <span v-if="stage === 'fixed'" class="text-green-700">{{ t('(直しました)') }}</span>
        <span v-else-if="stage === 'unchanged'">{{ t('(直しても変わりませんでした)') }}</span>
      </p>
      <div class="mt-2 flex gap-2">
        <button
          type="button"
          class="min-h-11 flex-1 rounded-lg bg-teal-700 px-3 text-sm font-bold text-white disabled:opacity-40"
          :disabled="!actions.inspect"
          data-testid="vent-inspect"
          @click="selected && emit('inspect', selected)"
        >
          {{ t('点検する') }}
        </button>
        <button
          type="button"
          class="min-h-11 flex-1 rounded-lg bg-red-700 px-3 text-sm font-bold text-white disabled:opacity-40"
          :disabled="!actions.fix"
          data-testid="vent-fix"
          @click="selected && emit('fix', selected)"
        >
          {{ t('直す') }}
        </button>
      </div>
    </div>
    <details v-if="entries.length > 0" class="mt-2 text-xs text-slate-700" open>
      <summary class="cursor-pointer font-bold">
        {{ t('点検の記録({count} 件)', { count: entries.length }) }}
      </summary>
      <ol class="mt-1 list-inside list-decimal space-y-0.5" data-testid="vent-bedside-results">
        <li v-for="(entry, i) in entries" :key="i">{{ entryText(t, entry) }}</li>
      </ol>
    </details>
  </section>
</template>
