<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { mdiRotateLeft, mdiRotateRight, mdiLockOutline, mdiCheckDecagram } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import type { Device } from '@/sim/cleaning/devices'
import { makeDisplay } from '@/sim/cleaning/display'
const props = defineProps<{ device: Device; unit: number; collected: boolean }>()
const canvas = ref<HTMLCanvasElement>()
const state = ref<'loading' | 'ready' | 'error'>('loading')
let display: ReturnType<typeof makeDisplay> | undefined
let start: { id: number; x: number; y: number } | undefined

async function show() {
  const { device, unit } = props
  start = undefined
  state.value = 'loading'
  try {
    if (!canvas.value) return
    display ??= makeDisplay(canvas.value)
    await display.show(device, unit)
    if (device === props.device && unit === props.unit) state.value = 'ready'
  } catch {
    if (device === props.device && unit === props.unit) state.value = 'error'
  }
}
function begin(event: PointerEvent) {
  if (!props.collected || !event.isPrimary) return
  canvas.value?.setPointerCapture(event.pointerId)
  start = { id: event.pointerId, x: event.clientX, y: event.clientY }
}
function move(event: PointerEvent) {
  if (!start || start.id !== event.pointerId) return
  display?.rotate(event.clientX - start.x, event.clientY - start.y)
  start.x = event.clientX
  start.y = event.clientY
}
function end(event: PointerEvent) {
  if (start?.id === event.pointerId) start = undefined
}
onMounted(show)
watch([() => props.device, () => props.unit], show)
onUnmounted(() => display?.dispose())
</script>
<template>
  <div
    class="relative overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_52%_37%,#d8fff7,#c7e7eb_54%,#93becb)]"
  >
    <div
      class="pointer-events-none absolute inset-x-[21%] bottom-[13%] h-[7%] rounded-full bg-slate-900/35 blur-lg"
    ></div>
    <canvas
      ref="canvas"
      :aria-label="t('機器を自由に回転')"
      :data-state="state"
      data-testid="collection-model"
      class="relative block h-[clamp(11rem,34dvh,21rem)] w-full select-none"
      :class="[
        collected ? 'cursor-grab touch-none active:cursor-grabbing' : 'opacity-30 brightness-0',
        { invisible: state !== 'ready' }
      ]"
      @pointerdown="begin"
      @pointermove="move"
      @pointerup="end"
      @pointercancel="end"
      @lostpointercapture="end"
      @contextmenu.prevent
    ></canvas>
    <span
      v-if="state !== 'ready'"
      class="absolute inset-0 grid place-items-center text-xs font-bold text-slate-700"
      role="status"
      >{{
        state === 'error' ? t('図鑑のCGを読み込めませんでした。') : t('機器を準備しています')
      }}</span
    >
    <div v-else-if="!collected" class="absolute inset-0 grid place-items-center">
      <span
        class="inline-flex items-center gap-1 rounded-full bg-ink-950/80 px-3 py-1.5 text-xs font-bold text-white"
        ><SvgIcon :path="mdiLockOutline" :size="16" />{{ t('100%で登録') }}</span
      >
    </div>
    <template v-else>
      <span
        class="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded-full bg-sim-900 px-2 py-1 text-[10px] font-bold text-white"
        ><SvgIcon :path="mdiCheckDecagram" :size="14" />{{ t('登録済み') }}</span
      >
      <button
        v-for="direction of [-1, 1]"
        :key="direction"
        class="absolute bottom-2 grid size-11 place-items-center rounded-full border border-white/60 bg-white/90 text-sim-900 shadow-sm hover:bg-white"
        :class="direction === -1 ? 'left-2' : 'right-2'"
        :aria-label="direction === -1 ? t('左に回す') : t('右に回す')"
        @click="display?.rotate((direction * Math.PI) / 2 / 0.009, 0)"
      >
        <SvgIcon :path="direction === -1 ? mdiRotateLeft : mdiRotateRight" :size="21" />
      </button>
      <span
        class="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-sim-950"
        >{{ t('ドラッグして回転') }}</span
      >
    </template>
  </div>
</template>
