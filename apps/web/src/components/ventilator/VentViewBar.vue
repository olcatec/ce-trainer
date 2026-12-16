<script setup lang="ts">
import {
  mdiBedOutline,
  mdiClipboardPulseOutline,
  mdiHeartPulse,
  mdiHospitalBuilding,
  mdiLungs,
  mdiStethoscope
} from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import type { VentTab } from '@/components/ventilator/stage'

const tab = defineModel<VentTab>({ required: true })
/** 症例でしばらく経ったときの印(!)を出す画面(caseHint.ts) */
const props = withDefaults(defineProps<{ alerts?: VentTab[] }>(), { alerts: () => [] })
const t = useT()
const _views: { id: VentTab; label: MessageKey; compact?: MessageKey; icon: string }[] = [
  { id: 'room', label: '病室', icon: mdiHospitalBuilding },
  { id: 'patient', label: '患者', icon: mdiBedOutline },
  { id: 'monitor', label: '生体情報モニタ', compact: 'モニタ', icon: mdiHeartPulse },
  { id: 'control', label: '人工呼吸器', compact: '呼吸器', icon: mdiLungs },
  { id: 'device', label: '回路点検', compact: '点検', icon: mdiStethoscope },
  { id: 'exam', label: '電子カルテ', icon: mdiClipboardPulseOutline }
]
</script>

<template>
  <div
    class="grid grid-cols-6 gap-0.5 bg-ink-900 p-1 sm:gap-1 lg:flex lg:bg-transparent"
    role="group"
    :aria-label="t('視点を選ぶ')"
    data-testid="vent-tabs"
  >
    <button
      v-for="item in _views"
      :key="item.id"
      type="button"
      :aria-label="
        props.alerts.includes(item.id)
          ? t('{label}(確かめるとよい画面)', { label: t(item.label) })
          : t(item.label)
      "
      :aria-pressed="tab === item.id"
      :data-testid="`vent-tab-${item.id}`"
      class="relative inline-flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md text-[10px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-white sm:min-h-11 sm:flex-row sm:gap-1.5 sm:text-xs lg:px-3 lg:text-sm lg:whitespace-nowrap"
      :class="
        tab === item.id ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-200 hover:bg-white/10'
      "
      @click="tab = item.id"
    >
      <SvgIcon :path="item.icon" :size="19" />
      <span class="hidden sm:inline">{{ t(item.label) }}</span>
      <span class="sm:hidden">{{ t(item.compact ?? item.label) }}</span>
      <span
        v-if="props.alerts.includes(item.id)"
        class="absolute -top-1 -right-0.5 grid size-5 animate-pulse place-items-center rounded-full bg-red-600 text-[11px] leading-none font-black text-white shadow ring-2 ring-ink-900 motion-reduce:animate-none"
        aria-hidden="true"
        :data-testid="`vent-tab-alert-${item.id}`"
        >!</span
      >
    </button>
  </div>
</template>
