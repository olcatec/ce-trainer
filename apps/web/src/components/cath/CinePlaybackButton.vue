<script setup lang="ts">
import { mdiPause, mdiPlay } from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'

const paused = defineModel<boolean>({ required: true })
const t = useT()
const label = computed(() => (paused.value ? t('透視を再開') : t('透視を一時停止')))
</script>

<template>
  <button
    type="button"
    :aria-label="label"
    :title="label"
    :class="[
      'pointer-events-auto inline-flex h-9 w-[5.25rem] shrink-0 items-center justify-center gap-1 rounded-lg text-xs font-bold whitespace-nowrap ring-1 ring-inset backdrop-blur-sm transition disabled:opacity-40',
      paused
        ? 'bg-teal-300 text-slate-950 ring-teal-200 hover:bg-teal-200'
        : 'bg-slate-900/75 text-white ring-white/30 hover:bg-slate-800'
    ]"
    @click="paused = !paused"
  >
    <SvgIcon :path="paused ? mdiPlay : mdiPause" :size="18" />
    {{ paused ? t('再開') : t('一時停止') }}
  </button>
</template>
