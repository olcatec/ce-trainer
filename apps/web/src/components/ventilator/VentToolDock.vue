<script setup lang="ts">
/**
 * PC の検査と点検は 3D に重ねる。閉じても選択や履歴は保持する。
 * スマホの電子カルテは、3D の電子カルテを低くして、検査の結果(血液ガス・レントゲン)を大きく見せる(2026-12-16 オーナー指示)
 */
import { mdiChevronRight, mdiClipboardPulseOutline, mdiStethoscope } from '@mdi/js'
import { ref, watch } from 'vue'
import { useT } from '@/i18n'
import SvgIcon from '@/components/ui/SvgIcon.vue'

const props = defineProps<{
  desktop: boolean
  fill: boolean
  questions: 'open' | 'closed' | null
  overview: boolean
  tool: 'inspect' | 'exam' | null
}>()
const open = defineModel<boolean>({ required: true })
const t = useT()
const body = ref<HTMLElement | null>(null)
watch(
  () => [props.tool, open.value],
  () => body.value?.scrollTo({ top: 0 }),
  { flush: 'post' }
)
</script>
<template>
  <aside
    v-show="tool && (!desktop || open || !overview)"
    :class="
      desktop
        ? [
            'pointer-events-none absolute right-3 bottom-20 z-10 flex min-h-0 flex-col items-end [&>*]:pointer-events-auto',
            questions === 'open' ? 'top-1/2' : questions === 'closed' ? 'top-33' : 'top-19'
          ]
        : fill
          ? tool === 'exam'
            ? 'h-[66%] w-full shrink-0 sm:landscape:h-full sm:landscape:w-[55%]'
            : 'h-[42%] w-full shrink-0 sm:landscape:h-full sm:landscape:w-[42%]'
          : 'w-full'
    "
    data-testid="vent-tool-dock"
  >
    <div
      v-if="desktop"
      class="flex shrink-0 justify-end"
      :class="open ? 'w-[min(34vw,28rem)] rounded-t-xl bg-ink-950/90 text-white' : ''"
    >
      <button
        type="button"
        data-testid="vent-tool-toggle"
        class="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-bold text-white"
        :class="
          open
            ? 'w-full rounded-t-xl hover:bg-white/10'
            : 'rounded-lg bg-ink-950/90 shadow-md hover:bg-ink-900'
        "
        :aria-expanded="open"
        @click="open = !open"
      >
        <SvgIcon
          :path="tool === 'exam' ? mdiClipboardPulseOutline : mdiStethoscope"
          :size="18"
          class="text-teal-300"
        />
        {{ tool === 'exam' ? t('電子カルテ') : t('回路点検') }}
        <span
          v-if="open"
          class="ml-auto flex items-center gap-1 text-xs font-normal text-slate-200"
        >
          {{ t('たたむ') }} <SvgIcon :path="mdiChevronRight" :size="17" />
        </span>
        <span v-else class="sr-only">{{ t('開く') }}</span>
      </button>
    </div>
    <div
      ref="body"
      v-show="open || !desktop"
      class="min-h-0 overflow-y-auto overscroll-contain"
      :class="
        desktop
          ? 'w-[min(34vw,28rem)] rounded-b-xl bg-slate-100/95 p-1 shadow-xl ring-1 ring-black/10'
          : fill
            ? 'h-full'
            : 'max-h-[60dvh]'
      "
    >
      <slot />
    </div>
  </aside>
</template>
