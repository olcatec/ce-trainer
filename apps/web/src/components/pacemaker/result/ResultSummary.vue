<script setup lang="ts">
/** 結果の上の要約: 所見・測定(閾値・感度)・安全(出力の安全域・心停止)の 3 つのまとまりの ○・× */
import { mdiAlertCircle, mdiCheckCircle, mdiMinusCircle } from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'

export interface SummaryRow {
  id: string
  ok: boolean
  neutral: boolean
}

const props = defineProps<{
  rows: SummaryRow[]
  /** 所見は問いの数で数える(行は 1 つにまとまっている)。記録しなかったときは null */
  findings: { correct: number; total: number } | null
}>()
const t = useT()

const GROUPS: { label: MessageKey; match: (id: string) => boolean }[] = [
  { label: '所見', match: id => id === 'rhythm' },
  { label: '測定', match: id => id.endsWith('-threshold') || id.endsWith('-sensing') },
  { label: '安全', match: id => id.endsWith('-margin') || id === 'pause' }
]

const _groups = computed(() =>
  GROUPS.map(group => {
    let judged = props.rows.filter(row => group.match(row.id) && !row.neutral).length
    let good = props.rows.filter(row => group.match(row.id) && !row.neutral && row.ok).length
    if (group.label === '所見') {
      judged = props.findings?.total ?? 0
      good = props.findings?.correct ?? 0
    }
    return {
      label: group.label,
      neutral: judged === 0,
      ok: judged > 0 && good === judged,
      text: judged === 0 ? t('対象外') : `${good} / ${judged}`
    }
  })
)
</script>

<template>
  <ul class="grid grid-cols-3 gap-2" data-testid="pm-result-summary">
    <li
      v-for="group in _groups"
      :key="group.label"
      class="flex flex-col items-center rounded-xl px-2 py-3"
      :class="
        group.neutral
          ? 'bg-slate-50 text-slate-500'
          : group.ok
            ? 'bg-teal-50 text-teal-800'
            : 'bg-orange-50 text-orange-800'
      "
    >
      <SvgIcon
        :path="group.neutral ? mdiMinusCircle : group.ok ? mdiCheckCircle : mdiAlertCircle"
        :size="28"
        :class="group.neutral ? 'text-slate-400' : group.ok ? 'text-teal-600' : 'text-orange-600'"
      />
      <span class="mt-1 text-sm font-bold">{{ t(group.label) }}</span>
      <span class="font-num text-xs">{{ group.text }}</span>
    </li>
  </ul>
</template>
