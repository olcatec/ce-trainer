<script setup lang="ts">
/**
 * 自前のジョイパッド(スマホで C アームの角度を変える)。倒した量(x: 右・y: 上が正。−1〜1)を知らせ、離すと 0 に戻る。
 * 速さへの直し方は sim/cath/quiz/angleControl.ts の joypadAngles
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { useT } from '@/i18n'

/** size は直径(px。省くと 132)。overlay は画像の上に重ねる半透明の見た目 */
const props = withDefaults(defineProps<{ size?: number; overlay?: boolean }>(), {
  size: 132,
  overlay: false
})
const emit = defineEmits<{ move: [x: number, y: number] }>()
const t = useT()

const SIZE = computed(() => props.size)
const KNOB = computed(() => Math.round(props.size * 0.41))
const RANGE = computed(() => (SIZE.value - KNOB.value) / 2)
const knob = ref({ x: 0, y: 0 })
const active = ref(false)
let _pointer: number | null = null
let _center = { x: 0, y: 0 }

function _set(clientX: number, clientY: number): void {
  let dx = clientX - _center.x
  let dy = clientY - _center.y
  const length = Math.hypot(dx, dy)
  if (length > RANGE.value) {
    dx = (dx / length) * RANGE.value
    dy = (dy / length) * RANGE.value
  }
  knob.value = { x: dx, y: dy }
  emit('move', dx / RANGE.value, -dy / RANGE.value)
}

function down(event: PointerEvent): void {
  if (_pointer !== null) return
  const target = event.currentTarget as HTMLElement
  const rect = target.getBoundingClientRect()
  _center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  _pointer = event.pointerId
  target.setPointerCapture(event.pointerId)
  active.value = true
  _set(event.clientX, event.clientY)
}

function move(event: PointerEvent): void {
  if (event.pointerId === _pointer) _set(event.clientX, event.clientY)
}

function up(event: PointerEvent): void {
  if (event.pointerId !== _pointer) return
  _pointer = null
  active.value = false
  knob.value = { x: 0, y: 0 }
  emit('move', 0, 0)
}

// 倒したまま消えたとき(画面の幅が変わったときなど)に、動き続けないよう戻す
onBeforeUnmount(() => emit('move', 0, 0))
</script>

<template>
  <div
    :class="[
      'relative shrink-0 touch-none rounded-full border shadow-inner select-none',
      overlay
        ? 'border-white/30 bg-slate-900/45 backdrop-blur-sm'
        : 'border-slate-300 bg-gradient-to-b from-slate-100 to-slate-200'
    ]"
    :style="{ width: `${SIZE}px`, height: `${SIZE}px` }"
    role="application"
    :aria-label="t('C アームの角度を変えるジョイパッド')"
    data-testid="cath-joypad"
    @pointerdown.prevent="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
  >
    <span
      class="absolute top-1 left-1/2 -translate-x-1/2 text-[10px] font-bold"
      :class="overlay ? 'text-white/70' : 'text-slate-500'"
      >CRA</span
    >
    <span
      class="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] font-bold"
      :class="overlay ? 'text-white/70' : 'text-slate-500'"
      >CAU</span
    >
    <span
      class="absolute top-1/2 left-1.5 -translate-y-1/2 text-[10px] font-bold"
      :class="overlay ? 'text-white/70' : 'text-slate-500'"
      >RAO</span
    >
    <span
      class="absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] font-bold"
      :class="overlay ? 'text-white/70' : 'text-slate-500'"
      >LAO</span
    >
    <span
      class="absolute rounded-full bg-gradient-to-b from-teal-500 to-teal-700 shadow-md ring-2 ring-white"
      :class="active ? '' : 'transition-transform duration-150'"
      :style="{
        width: `${KNOB}px`,
        height: `${KNOB}px`,
        left: `${(SIZE - KNOB) / 2}px`,
        top: `${(SIZE - KNOB) / 2}px`,
        transform: `translate(${knob.x}px, ${knob.y}px)`
      }"
    />
  </div>
</template>
