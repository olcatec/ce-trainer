<script setup lang="ts">
/**
 * 患者と C アームの 3D(カテ室)。角度が変わったときだけ描く。
 * スマホでは「C アームを表示」を押したときだけ作り、閉じたら捨てる(WebGL を 2 つ同時に長く持たない)
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useT } from '@/i18n'
import { CathRoom } from '@/sim/cath/room/roomScene'
import { angleLabel, type CarmAngles } from '@/sim/cath/xray/carmCamera'

const props = defineProps<{ angles: CarmAngles }>()
const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const failed = ref(false)
let _room: CathRoom | null = null
let _frame = 0
let _observer: ResizeObserver | null = null

function _draw(): void {
  if (_frame) return
  _frame = requestAnimationFrame(() => {
    _frame = 0
    if (!_room) return
    _room.setAngles(props.angles)
    _room.render()
  })
}

function _fit(): void {
  const element = canvas.value
  if (!element || !_room) return
  _room.resize(element.clientWidth, element.clientHeight)
  _draw()
}

onMounted(() => {
  if (!canvas.value) return
  try {
    _room = new CathRoom(canvas.value)
  } catch {
    failed.value = true
    return
  }
  _observer = new ResizeObserver(_fit)
  _observer.observe(canvas.value)
  _fit()
})

watch(
  () => [props.angles.lao, props.angles.cranial],
  () => _draw()
)

onBeforeUnmount(() => {
  cancelAnimationFrame(_frame)
  _observer?.disconnect()
  _room?.dispose()
  _room = null
})
</script>

<template>
  <figure class="relative overflow-hidden rounded-xl bg-slate-200" data-testid="cath-room">
    <canvas
      ref="canvas"
      class="block aspect-[4/3] w-full"
      :aria-label="t('患者と C アームの 3D。角度に合わせて C アームが回ります')"
      role="img"
    />
    <figcaption
      class="font-num absolute top-2 left-2 rounded bg-white/85 px-2 py-0.5 text-xs font-bold text-slate-800"
    >
      {{ angleLabel(angles) }}
    </figcaption>
    <p v-if="failed" class="absolute inset-0 grid place-items-center text-sm text-slate-600">
      {{ t('この端末では 3D を表示できません。') }}
    </p>
  </figure>
</template>
