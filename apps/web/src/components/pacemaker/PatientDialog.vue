<script setup lang="ts">
/** 患者のダイアログ。顔と、安静・歩行・速歩のボタン(レート応答の確かめに使う)。機器の画面の上に重ねる */
import { mdiClose } from '@mdi/js'
import { onMounted, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import PatientFace from './PatientFace.vue'

defineProps<{ level: number }>()
const emit = defineEmits<{ select: [level: number]; close: [] }>()

const t = useT()

const LEVELS: readonly { label: MessageKey; hint: MessageKey }[] = [
  { label: '安静', hint: '座って休んでもらう' },
  { label: '歩行', hint: 'その場で歩いてもらう' },
  { label: '速歩', hint: '早足で歩いてもらう' }
]

const closeButton = ref<HTMLButtonElement | null>(null)
onMounted(() => closeButton.value?.focus())
</script>

<template>
  <div
    class="absolute inset-0 z-20 grid place-items-center rounded-lg bg-black/55 p-2"
    data-testid="pm-patient-dialog"
    @click.self="emit('close')"
    @keydown.esc="emit('close')"
  >
    <section
      class="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"
      role="dialog"
      aria-modal="true"
      :aria-label="t('患者')"
    >
      <div class="flex items-center justify-between">
        <h2 class="font-bold">{{ t('患者') }}</h2>
        <button
          ref="closeButton"
          type="button"
          class="rounded-full p-1 text-slate-500 hover:bg-slate-100"
          :aria-label="t('閉じる')"
          data-testid="pm-patient-close"
          @click="emit('close')"
        >
          <SvgIcon :path="mdiClose" :size="22" />
        </button>
      </div>
      <div class="mt-3 flex items-center gap-4">
        <PatientFace :level="level" class="w-32 shrink-0 sm:w-40" />
        <p class="text-sm leading-relaxed text-slate-600">
          {{ t('患者に動いてもらうと、レート応答やモードスイッチの動きを確かめられます。') }}
        </p>
      </div>
      <div class="mt-4 grid grid-cols-3 gap-2">
        <button
          v-for="(item, index) in LEVELS"
          :key="item.label"
          type="button"
          :class="[
            'rounded-xl border px-2 py-2.5 text-center',
            level === index
              ? 'border-teal-600 bg-teal-600 text-white'
              : 'border-slate-300 text-slate-800 hover:border-teal-500'
          ]"
          :aria-pressed="level === index"
          :data-testid="`pm-patient-${index}`"
          @click="emit('select', index)"
        >
          <span class="block font-bold">{{ t(item.label) }}</span>
          <span
            :class="['block text-[11px]', level === index ? 'text-teal-50' : 'text-slate-500']"
            >{{ t(item.hint) }}</span
          >
        </button>
      </div>
    </section>
  </div>
</template>
