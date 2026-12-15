<script setup lang="ts">
import {
  mdiViewDashboardOutline,
  mdiHospitalBuilding,
  mdiStethoscope,
  mdiClipboardPulseOutline
} from '@mdi/js'
import { useT } from '@/i18n'
import SvgIcon from '@/components/ui/SvgIcon.vue'

const emit = defineEmits<{ jump: [to: 'inspect' | 'exam'] }>()
const overview = defineModel<boolean>({ required: true })
const t = useT()
const _modes = [
  { value: true, icon: mdiViewDashboardOutline, label: '並べて表示', id: 'overview' },
  { value: false, icon: mdiHospitalBuilding, label: '病室を移動', id: 'immersive' }
] as const
</script>

<template>
  <div
    class="flex shrink-0 items-center gap-1 px-2 py-1.5"
    :class="overview ? 'w-full justify-between' : 'border-r border-slate-600'"
  >
    <div
      class="flex rounded-lg bg-slate-700 p-0.5 text-sm font-bold"
      role="group"
      :aria-label="t('表示モード')"
    >
      <button
        v-for="mode in _modes"
        :key="mode.id"
        type="button"
        class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 focus-visible:outline-2 focus-visible:outline-white"
        :class="
          overview === mode.value
            ? 'bg-white text-teal-800 shadow-sm'
            : 'text-white hover:bg-slate-600'
        "
        :aria-pressed="overview === mode.value"
        :data-testid="'vent-layout-' + mode.id"
        @click="overview = mode.value"
      >
        <SvgIcon :path="mode.icon" :size="18" />
        {{ t(mode.label) }}
      </button>
    </div>
    <div v-if="overview" class="flex gap-2 text-sm font-bold text-white">
      <button
        type="button"
        class="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-slate-700 px-4 hover:bg-slate-600"
        data-testid="vent-jump-inspect"
        @click="emit('jump', 'inspect')"
      >
        <SvgIcon :path="mdiStethoscope" :size="18" />{{ t('回路点検') }}
      </button>
      <button
        type="button"
        class="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-teal-700 px-4 hover:bg-teal-600"
        data-testid="vent-jump-exam"
        @click="emit('jump', 'exam')"
      >
        <SvgIcon :path="mdiClipboardPulseOutline" :size="18" />{{ t('電子カルテ') }}
      </button>
    </div>
  </div>
</template>
