<script setup lang="ts">
import { mdiCrosshairsGps, mdiMagnifyPlusOutline } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
defineProps<{ highlight: boolean }>()
defineEmits<{ review: []; reset: [] }>()
const button =
  'grid size-11 touch-manipulation place-items-center rounded-full border border-slate-300/80 bg-white/95 text-slate-700 shadow-sm hover:text-sim-800 focus-visible:ring-2'
</script>
<template>
  <div class="pointer-events-auto mt-1 flex shrink-0 gap-1 lg:mt-1.5">
    <button
      :class="button"
      :aria-label="t('全体に戻す')"
      :title="t('全体に戻す')"
      @click="$emit('reset')"
    >
      <SvgIcon :path="mdiCrosshairsGps" :size="20" />
    </button>
    <button
      :class="[button, { 'ring-2 ring-amber-400 text-amber-900': highlight }]"
      :aria-label="t('拭き残しを拡大')"
      :title="t('拭き残しを拡大')"
      @click="$emit('review')"
    >
      <SvgIcon :path="mdiMagnifyPlusOutline" :size="21" />
    </button>
  </div>
</template>
