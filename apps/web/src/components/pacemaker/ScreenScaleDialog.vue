<script setup lang="ts">
/**
 * 画面の縮尺を合わせるダイアログ(2026-12-20 オーナー決定: 自動の推定 + カードで合わせ直し)。
 * カード(85.6 × 53.98 mm)を縦にして画面の枠に当て、枠の幅をカードの短い辺に合わせる。
 * スマホの幅にも収まるよう、短い辺で合わせる。高さは見える分だけ出す
 */
import { mdiClose } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import LabSlider from '@/components/cath/lab/LabSlider.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import { CARD_MM } from '@/sim/pacemaker/explore/screenScale'

const props = defineProps<{
  /** いま使っている CSS の 1 px の実寸(mm) */
  mmPerCssPx: number
  /** 端末から推定した値 */
  estimated: number
  /** カードに合わせた値を使っているか */
  calibrated: boolean
}>()
const emit = defineEmits<{ save: [mmPerCssPx: number | null]; close: [] }>()

const t = useT()

/** 枠の幅(CSS の px)。カードの短い辺に合わせる */
const frameWidth = ref(Math.round((CARD_MM.short / props.mmPerCssPx) * 2) / 2)
const MIN_WIDTH = 160
const MAX_WIDTH = 640
const draft = computed(() => CARD_MM.short / frameWidth.value)
const frameHeight = computed(() => CARD_MM.long / draft.value)

function nudge(delta: number): void {
  frameWidth.value = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, frameWidth.value + delta))
}

const closeButton = ref<HTMLButtonElement | null>(null)
/** 開く前にフォーカスがあった所(閉じたら戻す。見えないボタンから開いたときに位置を見失わない) */
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
onMounted(() => closeButton.value?.focus())
onBeforeUnmount(() => {
  if (opener?.isConnected) opener.focus()
})
</script>

<template>
  <div
    class="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-black/55 p-2"
    data-testid="vpm-scale-dialog"
    @click.self="emit('close')"
    @keydown.esc="emit('close')"
  >
    <section
      class="w-full max-w-xl rounded-2xl bg-white p-4 shadow-2xl sm:p-5"
      role="dialog"
      aria-modal="true"
      :aria-label="t('画面の縮尺を合わせる')"
    >
      <div class="flex items-center justify-between">
        <h2 class="font-bold">{{ t('画面の縮尺を合わせる') }}</h2>
        <button
          ref="closeButton"
          type="button"
          class="rounded-full p-1 text-slate-500 hover:bg-slate-100"
          :aria-label="t('閉じる')"
          data-testid="vpm-scale-close"
          @click="emit('close')"
        >
          <SvgIcon :path="mdiClose" :size="22" />
        </button>
      </div>
      <p class="mt-2 text-sm leading-relaxed text-slate-600">
        {{
          t(
            '波形を実寸(25 mm/s なら 1 秒が 25 mm)で描くために、画面の大きさを合わせます。キャッシュカードや運転免許証(85.6 × 54 mm)を縦にして枠の左上に当て、枠の幅をカードの幅に合わせてください。'
          )
        }}
      </p>
      <p class="mt-1 text-xs text-slate-500" data-testid="vpm-scale-status">
        {{
          calibrated
            ? t('いまはカードに合わせた縮尺です。')
            : t('いまは端末の種類から推定した縮尺です(1 割ほどずれることがあります)。')
        }}
      </p>
      <!-- カードの枠。幅だけを合わせるので、高さは見える分だけ出す -->
      <div class="mt-3 max-h-[38vh] overflow-hidden">
        <div
          class="rounded-[3mm] border-2 border-teal-600 bg-teal-50"
          :style="{ width: `${frameWidth}px`, height: `${frameHeight}px` }"
          data-testid="vpm-scale-frame"
        >
          <p class="px-2 pt-2 text-xs font-bold text-teal-800">{{ t('カードの幅') }}</p>
        </div>
      </div>
      <div class="mt-3 flex items-center gap-2">
        <button
          type="button"
          class="shrink-0 rounded-lg border border-slate-300 px-3 py-1 font-bold text-slate-700 hover:border-teal-500"
          :aria-label="t('枠を狭く')"
          data-testid="vpm-scale-minus"
          @click="nudge(-0.5)"
        >
          −
        </button>
        <LabSlider
          v-model="frameWidth"
          class="min-w-0 flex-1 grid-cols-[4rem_1fr_5rem]!"
          :label="t('枠の幅')"
          :min="MIN_WIDTH"
          :max="MAX_WIDTH"
          :step="0.5"
          :display="`${draft.toFixed(3)} mm/px`"
          data-testid="vpm-scale-slider"
        />
        <button
          type="button"
          class="shrink-0 rounded-lg border border-slate-300 px-3 py-1 font-bold text-slate-700 hover:border-teal-500"
          :aria-label="t('枠を広く')"
          data-testid="vpm-scale-plus"
          @click="nudge(0.5)"
        >
          ＋
        </button>
      </div>
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:border-teal-500"
          data-testid="vpm-scale-reset"
          @click="emit('save', null)"
        >
          {{ t('推定に戻す') }}
        </button>
        <button
          type="button"
          class="rounded-lg bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-700"
          data-testid="vpm-scale-save"
          @click="emit('save', draft)"
        >
          {{ t('この縮尺にする') }}
        </button>
      </div>
      <p class="mt-2 text-[11px] text-slate-400">
        {{ t('端末の種類からの推定は {mm} mm/px です。', { mm: estimated.toFixed(3) }) }}
      </p>
    </section>
  </div>
</template>
