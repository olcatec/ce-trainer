<script setup lang="ts">
/** バーチャル画面と同じ分野のクイック判定を往復する。Astro の見出し・説明にも静的に出す。 */
import { mdiArrowRight, mdiArrowLeft } from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'

const props = defineProps<{
  sim: 'cath' | 'pacemaker'
  expanded?: boolean
  placement: 'toolbar' | 'description' | 'heading' | 'result'
}>()
const t = useT()
const toQuick = computed(() => props.placement === 'toolbar' || props.placement === 'description')
const name = computed(() => {
  if (toQuick.value)
    return props.sim === 'cath' ? t('心カテクイック判定') : t('ペースメーカクイック判定')
  return props.sim === 'cath' ? t('バーチャル冠動脈') : t('バーチャルペースメーカプログラマ')
})
const labels = computed(() => ({
  toolbar: t('{name}で1問解く', { name: name.value }),
  description:
    props.sim === 'cath'
      ? t('心カテクイック判定で読影を試す')
      : t('ペースメーカクイック判定で波形を読む'),
  heading: props.sim === 'cath' ? t('バーチャル冠動脈へ') : t('プログラマへ'),
  result:
    props.sim === 'cath'
      ? t('バーチャル冠動脈で復習する')
      : t('バーチャルペースメーカプログラマで復習する')
}))
const styles = {
  toolbar: 'shrink-0 rounded-md bg-amber-300 px-2 text-xs text-ink-950 hover:bg-amber-200',
  description: 'rounded-lg bg-brand-700 px-3 py-2 text-sm text-white hover:bg-brand-800',
  heading: 'min-h-10 text-xs text-slate-600 underline-offset-4 hover:text-sim-800 hover:underline',
  result: 'min-h-10 text-sm text-sim-800 underline-offset-4 hover:underline'
}
</script>

<template>
  <a
    :href="toQuick ? '/' + sim + '-quick/' : '/' + sim + '/explore/'"
    :data-track="sim + (toQuick ? '_explore_quick_' : '_quick_explore_') + placement"
    :aria-label="placement === 'toolbar' ? labels.toolbar : undefined"
    :title="name"
    class="inline-flex items-center justify-center gap-1 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sim-500"
    :class="styles[placement]"
  >
    <SvgIcon v-if="placement === 'heading'" :path="mdiArrowLeft" :size="16" />
    <template v-if="placement === 'toolbar'">
      <span :class="{ 'hidden lg:inline': !expanded }">{{ labels.toolbar }}</span>
      <span v-if="!expanded" class="lg:hidden">{{ t('1問解く') }}</span>
    </template>
    <template v-else>{{ labels[placement] }}</template>
    <SvgIcon v-if="placement !== 'heading'" :path="mdiArrowRight" :size="16" />
  </a>
</template>
