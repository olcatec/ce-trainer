<script setup lang="ts">
import { mdiPause, mdiPlay, mdiStepBackward, mdiStepForward } from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'

defineOptions({ inheritAttrs: false })
defineProps<{ disabled: boolean; iconOnly?: boolean }>()
const emit = defineEmits<{ step: [direction: -1 | 1] }>()
const paused = defineModel<boolean>({ required: true })
const t = useT()
const _stepClass =
  'grid size-9 place-items-center rounded-lg bg-slate-900/85 text-white ring-1 ring-inset ring-white/30 hover:bg-slate-700 active:bg-teal-700 disabled:opacity-40'
const label = computed(() => (paused.value ? t('透視を再開') : t('透視を一時停止')))
</script>

<template>
  <div
    class="pointer-events-auto inline-flex shrink-0 items-center gap-1"
    role="group"
    :aria-label="t('透視')"
  >
    <button
      v-if="paused"
      type="button"
      :class="_stepClass"
      :disabled="disabled"
      :aria-label="t('1コマ戻す')"
      :title="t('1コマ戻す')"
      data-testid="cath-step-backward"
      @click="emit('step', -1)"
    >
      <SvgIcon :path="mdiStepBackward" :size="20" />
    </button>
    <button
      v-bind="$attrs"
      type="button"
      :disabled="disabled"
      :aria-label="label"
      :title="label"
      :class="[
        'inline-flex h-9 items-center justify-center gap-1 rounded-lg text-xs font-bold whitespace-nowrap ring-1 ring-inset backdrop-blur-sm transition disabled:opacity-40',
        iconOnly ? 'w-9' : paused ? 'w-16 max-[440px]:w-9' : 'w-[5.25rem]',
        paused
          ? 'bg-teal-300 text-slate-950 ring-teal-200 hover:bg-teal-200'
          : 'bg-slate-900/75 text-white ring-white/30 hover:bg-slate-800'
      ]"
      @click="paused = !paused"
    >
      <SvgIcon :path="paused ? mdiPlay : mdiPause" :size="18" />
      <span v-if="!iconOnly" :class="{ 'max-[440px]:sr-only': paused }">{{
        paused ? t('再開') : t('一時停止')
      }}</span>
    </button>
    <button
      v-if="paused"
      type="button"
      :class="_stepClass"
      :disabled="disabled"
      :aria-label="t('1コマ進める')"
      :title="t('1コマ進める')"
      data-testid="cath-step-forward"
      @click="emit('step', 1)"
    >
      <SvgIcon :path="mdiStepForward" :size="20" />
    </button>
  </div>
</template>
