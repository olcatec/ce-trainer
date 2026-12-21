<script setup lang="ts">
/**
 * クイック判定の「設定を変える」(2026-12-21 オーナー決定: バーチャルペースメーカーの縦画面の「設定」を使い回す)。
 * 分類の一覧から 1 画面を開いて値を変え、「プログラム」で送ると、見どころをその設定で録り直す(useQuickProgram)。
 * 2D(canvas)で描くので、波形の WebGL のコンテキストは増えない
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useT } from '@/i18n'
import { ParamsScreen } from '@/sim/pacemaker/screen/ParamsScreen'
import type { SettingsChange, View } from '@/sim/pacemaker/types'

const props = defineProps<{
  /** いまの機器(変えた設定を重ねたもの) */
  view: View
  busy: boolean
  failed: boolean
  /** 元の設定から変えているか */
  changed: boolean
}>()
const emit = defineEmits<{ program: [change: SettingsChange]; reset: [] }>()

const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const aspect = ref('480 / 600')
let _screen: ParamsScreen | null = null
let _observer: ResizeObserver | null = null
let _disposed = false

function _fit(): void {
  if (_screen && canvas.value && canvas.value.clientWidth > 0)
    _screen.fitTo(canvas.value.clientWidth)
}

onMounted(async () => {
  if (!canvas.value) return
  const screen = await ParamsScreen.create(
    canvas.value,
    props.view,
    t,
    { program: change => emit('program', change) },
    size => (aspect.value = `${size.width} / ${size.height}`)
  )
  if (_disposed) return screen.destroy()
  _screen = screen
  _fit()
  _observer = new ResizeObserver(_fit)
  _observer.observe(canvas.value)
})

// 録り直した後・元に戻した後は、送った値を表示に合わせる
watch(
  () => props.view.permanent,
  () => _screen?.update(props.view)
)

onBeforeUnmount(() => {
  _disposed = true
  _observer?.disconnect()
  _screen?.destroy()
  _screen = null
})
</script>

<template>
  <div class="space-y-2" data-testid="pmq-program">
    <p class="text-xs text-slate-600">
      {{ t('値を変えて「プログラム」で送ると、その設定で見どころを録り直して流します。') }}
    </p>
    <div class="mx-auto max-w-md">
      <canvas
        ref="canvas"
        class="block w-full rounded-lg"
        :style="{ aspectRatio: aspect }"
        data-testid="pmq-program-canvas"
      />
    </div>
    <div class="flex flex-wrap items-center gap-3 text-sm">
      <button
        type="button"
        class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        :disabled="!changed || busy"
        data-testid="pmq-program-reset"
        @click="emit('reset')"
      >
        {{ t('元の設定に戻す') }}
      </button>
      <span v-if="busy" class="text-slate-500" role="status">{{ t('録り直しています…') }}</span>
      <span v-else-if="failed" class="text-red-700" role="alert">
        {{ t('この設定では録り直せませんでした。') }}
      </span>
      <span v-else-if="changed" class="text-teal-700" role="status" data-testid="pmq-programmed">
        {{ t('変えた設定で流しています') }}
      </span>
    </div>
  </div>
</template>
