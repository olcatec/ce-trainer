<script setup lang="ts">
/**
 * 症例の案内(基礎の課題の問いの区画と同じ場所・同じ形。2026-12-16 オーナー指示)。何をすればよいかを出し、
 * しばらく経ったら、印の付いた画面を見るよう促す(印は画面の切り替えボタンに出す。caseHint.ts)
 */
import { useT } from '@/i18n'

defineProps<{ hint: boolean }>()
const emit = defineEmits<{ findings: [] }>()
const t = useT()
const open = defineModel<boolean>('open', { default: true })
</script>

<template>
  <section
    class="mt-1 rounded-lg border border-teal-200 bg-white px-3 py-2 text-slate-900"
    data-testid="vent-case-guide"
  >
    <div class="flex items-center gap-2">
      <p class="text-sm font-bold text-teal-800">
        {{ t('全体を見て、問題点を探して解決してください') }}
      </p>
      <button
        type="button"
        class="ml-auto shrink-0 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
        :aria-expanded="open"
        data-testid="vent-case-guide-toggle"
        @click="open = !open"
      >
        {{ open ? t('たたむ') : t('案内を開く') }}
      </button>
    </div>
    <div v-if="open" class="mt-1">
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
