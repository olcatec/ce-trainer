<script setup lang="ts">
/**
 * クイック判定の 1 枚の絵(QuickScreen): 見どころの波形・いまの設定・「設定を変える」と設定の画面(2026-12-21 オーナー決定)。
 * 絵の中のボタンは、画面の読み上げ・キーボードのために見えない HTML のボタンとしても置く(Tab で入ると見える)
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useT } from '@/i18n'
import { QuickScreen, type QuickScreenClip } from '@/sim/pacemaker/quick/QuickScreen'
import { settingsRows } from '@/sim/pacemaker/quick/settingsRows'
import { BASE_PAPER_SPEED, PAPER_SPEEDS } from '@/sim/pacemaker/screen/speeds'
import type { SettingsChange, View } from '@/sim/pacemaker/types'

const props = defineProps<{
  clip: QuickScreenClip
  /** 録り直した回数(変わったら流し直す) */
  revision: number
  atrialLead: boolean
  /** いまの機器(変えた設定を重ねたもの) */
  view: View
  busy: boolean
  failed: boolean
  changed: boolean
  /** 初めから設定の画面を開いておく(結果の画面) */
  initialOpen?: boolean
}>()
const emit = defineEmits<{
  program: [change: SettingsChange]
  reset: []
  toggle: [open: boolean]
}>()

const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const failedToStart = ref(false)
const open = ref(false)
const frozen = ref(false)
const paperSpeed = ref(BASE_PAPER_SPEED)
/** スマホ(幅 640 px 未満)は波形の線・名前・マーカーを大きく見せる(開いたときの幅で決める) */
const _compact = window.matchMedia('(max-width: 639px)').matches
const aspect = ref(`${_compact ? 640 : 1200} / 400`)
let _screen: QuickScreen | null = null
let _observer: ResizeObserver | null = null
let _disposed = false

function _fit(): void {
  if (_screen && canvas.value) _screen.fitTo(canvas.value.clientWidth)
}

onMounted(async () => {
  if (!canvas.value) return
  try {
    const screen = await QuickScreen.create(canvas.value, props.clip, {
      compact: _compact,
      atrialLead: props.atrialLead,
      view: props.view,
      t,
      program: change => emit('program', change),
      reset: () => emit('reset'),
      toggle: next => {
        open.value = next
        emit('toggle', next)
      },
      onResize: size => (aspect.value = `${size.width} / ${size.height}`),
      onFreeze: value => (frozen.value = value),
      onPaper: value => (paperSpeed.value = value)
    })
    if (_disposed) return screen.destroy()
    _screen = screen
    _screen.setStatus({ busy: props.busy, failed: props.failed, changed: props.changed })
    if (props.initialOpen) screen.setOpen(true)
    aspect.value = `${screen.size.width} / ${screen.size.height}`
    _fit()
    _observer = new ResizeObserver(_fit)
    _observer.observe(canvas.value)
  } catch {
    failedToStart.value = true
  }
})

watch(
  () => props.revision,
  () => _screen?.setClip(props.clip)
)
watch(
  () => props.view,
  view => _screen?.setView(view)
)
watch(
  () => [props.busy, props.failed, props.changed] as const,
  ([busy, failed, changed]) => _screen?.setStatus({ busy, failed, changed })
)

onBeforeUnmount(() => {
  _disposed = true
  _observer?.disconnect()
  _screen?.destroy()
  _screen = null
})

/** 見えないボタンから開く・閉じる(絵の中のボタンと同じ) */
function toggleFromDom(): void {
  _screen?.setOpen(!open.value)
}

const statusText = () =>
  props.busy
    ? t('録り直しています…')
    : props.failed
      ? t('この設定では録り直せませんでした。')
      : props.changed
        ? t('変えた設定で流しています')
        : ''
</script>

<template>
  <div class="overflow-hidden rounded-xl bg-[#070b14]" data-testid="pmq-screen">
    <canvas
      ref="canvas"
      class="block h-auto w-full"
      :style="{ aspectRatio: aspect }"
      role="img"
      :aria-label="t('体表心電図・心内心電図とマーカーの波形(繰り返し再生)')"
      data-testid="pmq-screen-canvas"
    />
    <p v-if="failedToStart" class="px-4 py-3 text-sm text-red-200">
      {{ t('波形を表示できませんでした。') }}
    </p>
    <div
      class="sr-only focus-within:not-sr-only focus-within:flex focus-within:flex-wrap focus-within:gap-2 focus-within:p-2 [&>*]:whitespace-nowrap"
    >
      <label class="flex items-center gap-1 rounded-lg bg-white px-2 text-sm text-slate-800">
        {{ t('ペーパースピード') }}
        <select
          :value="paperSpeed"
          data-testid="pmq-paper"
          @change="_screen?.setPaperSpeed(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="option in PAPER_SPEEDS" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
      </label>
      <button
        type="button"
        class="rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-slate-800"
        :aria-pressed="frozen"
        data-testid="pmq-freeze"
        @click="_screen?.toggleFreeze()"
      >
        {{ frozen ? t('フリーズ解除') : t('フリーズ') }}
      </button>
      <button
        type="button"
        class="rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-slate-800"
        :aria-expanded="open"
        data-testid="pmq-program-toggle"
        @click="toggleFromDom"
      >
        {{ open ? t('閉じる') : t('設定を変える') }}
      </button>
      <button
        type="button"
        class="rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-slate-800 disabled:opacity-50"
        :disabled="!changed || busy"
        data-testid="pmq-program-reset"
        @click="emit('reset')"
      >
        {{ t('元の設定に戻す') }}
      </button>
    </div>
    <div class="sr-only" data-testid="pmq-settings">
      <h3>{{ t('いまの設定') }}</h3>
      <dl>
        <template v-for="row in settingsRows(view, t)" :key="row.label">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </template>
      </dl>
    </div>
    <p class="sr-only" role="status" :data-testid="changed && !busy ? 'pmq-programmed' : undefined">
      {{ statusText() }}
    </p>
  </div>
</template>
