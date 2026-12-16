<script setup lang="ts">
/** 症例の案内。スマホでは患者の札の横から手順を開き、PC では右上に置く。 */
import { mdiChevronUp, mdiHelpCircleOutline } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'

defineProps<{ hint: boolean }>()
const emit = defineEmits<{ findings: [] }>()
const t = useT()
const open = defineModel<boolean>('open', { default: true })
</script>

<template>
  <section
    class="contents lg:absolute lg:top-18 lg:right-3 lg:z-20 lg:mt-1 lg:block lg:max-h-[calc(50%-5.5rem)] lg:w-[min(34vw,28rem)] lg:overflow-auto lg:overscroll-contain lg:rounded-lg lg:border lg:border-teal-200 lg:bg-white lg:px-3 lg:py-2 lg:text-slate-900 lg:shadow-xl"
    data-testid="vent-case-guide"
  >
    <div class="col-start-2 row-start-1 flex items-center gap-2">
      <p class="hidden text-sm font-bold text-teal-800 lg:block">
        {{ t('全体を見て、問題点を探して解決してください') }}
      </p>
      <button
        type="button"
        class="relative ml-auto flex h-11 w-11 shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg bg-teal-800 text-[11px] leading-tight font-bold text-white hover:bg-teal-700 focus-visible:outline-2 focus-visible:outline-teal-400 lg:h-auto lg:w-auto lg:rounded-md lg:bg-transparent lg:px-2 lg:py-1 lg:text-xs lg:font-normal lg:text-slate-600 lg:hover:bg-slate-100"
        :aria-label="open ? t('たたむ') : t('案内を開く')"
        :aria-expanded="open"
        data-testid="vent-case-guide-toggle"
        @click="open = !open"
      >
        <SvgIcon class="lg:hidden" :path="open ? mdiChevronUp : mdiHelpCircleOutline" :size="19" />
        <span class="lg:hidden">{{ open ? t('たたむ') : t('案内') }}</span>
        <span class="hidden lg:inline">{{ open ? t('たたむ') : t('案内を開く') }}</span>
      </button>
    </div>
    <div
      v-if="open"
      class="col-span-2 mt-1 rounded-lg bg-white text-slate-900 max-lg:border max-lg:border-teal-200 max-lg:px-3 max-lg:py-2"
    >
      <p class="mb-1 text-sm font-bold text-teal-800 lg:hidden">
        {{ t('全体を見て、問題点を探して解決してください') }}
      </p>
      <ol class="list-decimal space-y-0.5 pl-5 text-sm leading-relaxed">
        <li>{{ t('病室・患者・生体情報モニタ・人工呼吸器の画面で、おかしな所を探す') }}</li>
        <li>{{ t('回路点検や電子カルテ(血液ガス・レントゲン)で確かめる') }}</li>
        <li>{{ t('設定を変える・直すなどして解決する') }}</li>
        <li>{{ t('落ち着いたら「所見へ」で、何が起きていたかを答える') }}</li>
      </ol>
      <p
        v-if="hint"
        class="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-900"
        role="status"
        data-testid="vent-case-hint"
      >
        {{ t('ヒント: 切り替えボタンに「!」の付いた画面を見てみましょう。') }}
      </p>
      <div class="mt-2 flex justify-end">
        <button
          type="button"
          class="rounded-lg border border-teal-700 px-4 py-1.5 text-sm font-bold text-teal-700 hover:bg-teal-50"
          data-testid="vent-case-guide-findings"
          @click="emit('findings')"
        >
          {{ t('所見へ') }}
        </button>
      </div>
    </div>
  </section>
</template>
