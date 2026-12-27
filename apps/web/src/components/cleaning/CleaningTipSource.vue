<script setup lang="ts">
import { LINKS, type Tip } from '@/sim/cleaning/tips'
import { t } from '@/i18n'
defineProps<{ tip: Tip }>()
</script>
<template>
  <p class="mt-2 text-sm text-slate-600">
    <strong v-if="tip.historyFor" class="mr-1 text-sim-800">{{ t('機器の歴史') }}</strong>
    {{ t(tip.text) }}
  </p>
  <a
    :href="LINKS[tip.source]"
    target="_blank"
    rel="noopener noreferrer"
    class="mt-1 inline-block text-xs text-sim-700 underline"
    >{{ t('出典を見る') }}</a
  >
</template>
