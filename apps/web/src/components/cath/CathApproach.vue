<script setup lang="ts">
import { useT } from '@/i18n'
import type { CathApproach } from '@/components/cath/play/useCathApproach'

defineProps<{ dark?: boolean; compact?: boolean }>()
const approach = defineModel<CathApproach>({ required: true })
const t = useT()
</script>

<template>
  <label class="inline-flex items-center gap-2 text-xs font-bold">
    <span :class="[dark ? 'sr-only' : 'text-slate-600', compact && 'max-sm:sr-only']">{{
      t('カテーテルの経路')
    }}</span>
    <select
      v-model="approach"
      :class="[
        'rounded-lg border px-2 py-1.5 text-xs font-bold',
        dark
          ? 'border-white/30 bg-slate-900 text-white'
          : 'border-slate-300 bg-white text-slate-800'
      ]"
      :title="t('カテーテルの経路')"
      data-testid="cath-approach"
      @keydown.stop
    >
      <option value="femoral">{{ t('大腿') }}</option>
      <option value="right_arm">{{ t('右橈骨') }}</option>
    </select>
  </label>
</template>
