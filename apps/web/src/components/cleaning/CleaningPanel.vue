<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { mdiClose } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'

const props = defineProps<{
  menu: 'summary' | 'rush' | 'events' | 'collection' | 'options'
  saving: boolean
  fromResult: boolean
}>()
const emit = defineEmits<{ close: []; replay: [] }>()
const close = ref<HTMLButtonElement>()
const previous = document.activeElement
const title = computed(() =>
  t(
    (
      {
        summary: '今回の記録',
        rush: '返却ラッシュ終了！',
        events: 'メニュー',
        collection: 'ピカピカ図鑑',
        options: '道具と薬剤'
      } as const
    )[props.menu]
  )
)
const dock = computed(() => props.menu !== 'rush' && props.menu !== 'summary')
onMounted(() => close.value?.focus({ preventScroll: true }))
onUnmounted(() => {
  if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
})
</script>
<template>
  <div
    class="fixed inset-0 z-50 grid place-items-center bg-ink-950/55 p-3 backdrop-blur-sm"
    :class="dock && 'xl:justify-items-end xl:bg-ink-950/20 xl:p-4 xl:backdrop-blur-none'"
    @keydown.esc="emit('close')"
    @click.self="emit('close')"
  >
    <section
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      class="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      :class="[
        menu === 'collection' ? 'max-w-3xl' : 'max-w-lg',
        dock && 'xl:h-full xl:max-h-none xl:w-[42vw] xl:max-w-[650px]'
      ]"
    >
      <div class="flex shrink-0 items-center justify-between px-4 py-2 sm:px-5">
        <h2 class="text-lg font-bold">{{ title }}</h2>
        <button
          ref="close"
          class="grid size-10 place-items-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
          :aria-label="t('閉じる')"
          @click="emit('close')"
        >
          <SvgIcon :path="mdiClose" :size="21" />
        </button>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 sm:px-5">
        <slot />
      </div>
      <div
        class="flex shrink-0 items-center gap-2 border-t border-slate-100 bg-white px-4 py-3 text-sm font-bold sm:px-5"
      >
        <a
          v-if="menu === 'summary'"
          :href="saving ? undefined : '/'"
          :aria-disabled="saving"
          class="px-2 text-center text-sim-800 underline aria-disabled:text-slate-400"
          >{{ t('ホームへ戻る') }}</a
        >
        <button
          v-if="menu === 'rush'"
          class="flex-1 rounded-xl bg-slate-100 py-3 text-slate-700 hover:bg-slate-200"
          @click="emit('close')"
        >
          {{ t('通常の清拭に戻る') }}
        </button>
        <button
          class="flex-1 rounded-xl bg-sim-700 py-3 text-white hover:bg-sim-800"
          @click="menu === 'rush' ? emit('replay') : emit('close')"
        >
          {{ t(menu === 'rush' ? 'もう一度挑戦' : fromResult ? '結果に戻る' : '清拭を続ける') }}
        </button>
      </div>
    </section>
  </div>
</template>
