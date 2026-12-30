<script setup lang="ts">
import { computed } from 'vue'
import { tipCategory, tipReference, type Tip } from '@/sim/cleaning/tips'
import { t } from '@/i18n'

const props = defineProps<{ tip: Tip }>()
const reference = computed(() => tipReference(props.tip))
</script>
<template>
  <p class="mt-2 text-sm text-slate-700">
    <strong class="mr-1 text-sim-800">{{ t(tipCategory(tip)) }}</strong>
    {{ t(tip.text) }}
  </p>
  <p v-if="tip.detail" class="mt-1 text-sm leading-relaxed text-slate-600">{{ t(tip.detail) }}</p>
  <p
    v-if="reference.title"
    data-testid="tip-reference"
    class="mt-2 text-xs leading-relaxed text-slate-600"
  >
    {{ t(reference.title) }}
    <span v-if="reference.page">{{ t('PDF {n}ページ', { n: reference.page }) }}</span>
    <span v-else-if="reference.section">{{ reference.section }}</span>
  </p>
  <a
    :href="reference.href"
    target="_blank"
    rel="noopener noreferrer"
    class="inline-flex min-h-10 items-center text-xs font-bold text-sim-700 underline"
    >{{ t('出典を見る') }}</a
  >
</template>
