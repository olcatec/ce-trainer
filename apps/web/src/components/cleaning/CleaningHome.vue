<script setup lang="ts">
import { ref, watch } from 'vue'
import { mdiHomeOutline } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'

const props = defineProps<{ running: boolean; saving: boolean }>()
const emit = defineEmits<{ opening: [] }>()
const dialog = ref<HTMLDialogElement>()

function open() {
  emit('opening')
  dialog.value?.showModal()
}
function goHome() {
  if (!props.saving) window.location.assign('/')
}
// 確認中に時間切れになったら、ラッシュの結果を表示する。
watch(
  () => props.running,
  running => {
    if (!running) dialog.value?.close()
  }
)
</script>
<template>
  <button
    type="button"
    data-testid="cleaning-home"
    :aria-label="t('ホームへ戻る')"
    :title="t('ホームへ戻る')"
    class="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10 text-white hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-sim-200"
    @click="open"
  >
    <SvgIcon :path="mdiHomeOutline" :size="23" />
  </button>
  <dialog
    ref="dialog"
    aria-labelledby="cleaning-home-title"
    aria-describedby="cleaning-home-notice"
    class="pointer-events-auto m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl bg-white p-5 text-ink-950 shadow-2xl backdrop:bg-ink-950/60 backdrop:backdrop-blur-sm"
  >
    <h2 id="cleaning-home-title" class="text-lg font-bold">{{ t('ホームに戻りますか？') }}</h2>
    <p id="cleaning-home-notice" class="mt-2 text-sm leading-relaxed text-slate-700">
      {{
        t(
          running
            ? '今回のラッシュは記録されません。確認中も残り時間は減ります。'
            : '清拭中の機器の進み具合は保存されません。'
        )
      }}
    </p>
    <p v-if="saving" role="status" class="mt-2 text-sm text-sim-800">
      {{ t('アカウントに保存中…') }}
    </p>
    <div class="mt-5 flex gap-3 text-sm font-bold">
      <button
        type="button"
        autofocus
        class="min-h-11 flex-1 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200"
        @click="dialog?.close()"
      >
        {{ t('キャンセル') }}
      </button>
      <button
        type="button"
        class="min-h-11 flex-1 rounded-xl bg-sim-700 text-white hover:bg-sim-800 disabled:opacity-50"
        :disabled="saving"
        @click="goHome"
      >
        {{ t('OK') }}
      </button>
    </div>
  </dialog>
</template>
