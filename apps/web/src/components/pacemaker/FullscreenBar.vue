<script setup lang="ts">
/** 全画面のときに機器の画面の上に出すボタン(チェックを終える・全画面を終える) */
import { mdiFlagCheckered, mdiFullscreenExit } from '@mdi/js'
import { ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'

/** noFinish: 「チェックを終える」を出さない(バーチャルペースメーカプログラマ) */
defineProps<{ noFinish?: boolean }>()
const emit = defineEmits<{ finish: []; exit: [] }>()
const t = useT()
const exitButton = ref<HTMLButtonElement | null>(null)

/** 全画面に入ったとき、フォーカスを「全画面を終える」へ移す */
defineExpose({ focus: () => exitButton.value?.focus() })
</script>

<template>
  <div class="mb-1 flex gap-2">
    <slot />
    <button
      v-if="!noFinish"
      type="button"
      class="inline-flex h-6 items-center gap-1 rounded-md bg-sim-600 px-2.5 text-xs font-bold text-white hover:bg-sim-500"
      data-testid="pm-finish-html-fullscreen"
      @click="emit('finish')"
    >
      <SvgIcon :path="mdiFlagCheckered" :size="14" />
      {{ t('チェックを終える') }}
    </button>
    <button
      ref="exitButton"
      type="button"
      class="inline-flex h-6 items-center gap-1 rounded-md bg-white/10 px-2 text-xs text-slate-200 hover:bg-white/20"
      data-testid="pm-fullscreen-exit"
      @click="emit('exit')"
    >
      <SvgIcon :path="mdiFullscreenExit" :size="16" />
      {{ t('全画面を終える') }}
    </button>
  </div>
</template>
