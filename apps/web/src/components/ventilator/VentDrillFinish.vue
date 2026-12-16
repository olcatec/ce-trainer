<script setup lang="ts">
import { useT } from '@/i18n'

defineProps<{ unanswered: number; busy: boolean }>()
const emit = defineEmits<{ back: []; finish: [] }>()
const t = useT()
</script>

<template>
  <section
    class="mx-2 mt-2 max-w-2xl rounded-2xl border border-slate-200 p-6"
    data-testid="vent-drill-finish"
  >
    <p class="text-sm">
      {{
        unanswered > 0
          ? t('答えていない問いが {count} 個あります。答えていない問いは不正解になります。', {
              count: unanswered
            })
          : t('すべての問いに答えました。正誤は結果の画面で出します。')
      }}
    </p>
    <div class="mt-6 flex justify-end gap-2">
      <button
        type="button"
        class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        :disabled="busy"
        data-testid="vent-back"
        @click="emit('back')"
      >
        {{ t('プレイに戻る') }}
      </button>
      <button
        type="button"
        class="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
        :disabled="busy"
        data-testid="vent-finish"
        @click="emit('finish')"
      >
        {{ t('終えて結果へ') }}
      </button>
    </div>
  </section>
</template>
