<script setup lang="ts">
/**
 * 患者と C アームの 3D(カテ室)。角度が変わったときだけ描く(速くても 20 fps まで)。
 * 造影のレンダラー(renderer)を借りて描き、WebGL のコンテキストを増やさない
 * (スマホは数とメモリの上限が小さく、2 つ目を作ると造影の方が失われることがある)。
 * 造影を描けない端末(standalone)だけ、自分のコンテキストを作る
 */
import type { WebGLRenderer } from 'three'
import { onBeforeUnmount, ref, watch } from 'vue'
import { useT } from '@/i18n'
import { CathRoom } from '@/sim/cath/room/roomScene'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'

const props = defineProps<{
  angles: CarmAngles
  renderer: WebGLRenderer | null
  standalone: boolean
  /** 横長に詰める(スマホでジョイパッドの横に置くとき) */
  compact?: boolean
  /** 親の大きさいっぱいに描き、角度の文字を出さない(バーチャル冠動脈の 3D の中に置くとき) */
  fill?: boolean
}>()
const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const failed = ref(false)
const MIN_INTERVAL_MS = 1000 / 20
let _room: CathRoom | null = null
let _frame = 0
let _drawnAt = -Infinity
let _observer: ResizeObserver | null = null

function _draw(): void {
  if (_frame) return
  _frame = requestAnimationFrame(now => {
    _frame = 0
    if (!_room) return
    if (now - _drawnAt < MIN_INTERVAL_MS) {
      _draw()
      return
    }
    _drawnAt = now
    _room.setAngles(props.angles)
    _room.render()
  })
}

function _fit(): void {
  const element = canvas.value
  if (!element || !_room) return
  _room.resize(element.clientWidth, element.clientHeight)
  _drawnAt = -Infinity
  _draw()
}

function _release(): void {
  cancelAnimationFrame(_frame)
  _frame = 0
  _observer?.disconnect()
  _observer = null
  _room?.dispose()
  _room = null
}

// 造影の準備ができたら(か、造影を描けないと分かったら)作る。造影が片付いたら捨てる
watch(
  () => [canvas.value, props.renderer, props.standalone] as const,
  ([element, shared, standalone]) => {
    _release()
    failed.value = false
    if (!element || (!shared && !standalone)) return
    try {
      _room = new CathRoom(element, shared)
    } catch {
      failed.value = true
      return
    }
    _observer = new ResizeObserver(_fit)
    _observer.observe(element)
    _fit()
  },
  { immediate: true, flush: 'post' }
)

watch(
  () => [props.angles.lao, props.angles.cranial],
  () => _draw()
)

onBeforeUnmount(_release)
</script>

<template>
  <figure
    :class="['relative overflow-hidden bg-slate-200', fill ? 'h-full w-full' : 'rounded-xl']"
    data-testid="cath-room"
  >
    <canvas
      ref="canvas"
      class="block w-full"
      :class="fill ? 'h-full' : compact ? 'aspect-[16/10]' : 'aspect-[4/3]'"
      :aria-label="t('患者と C アームの 3D。角度に合わせて C アームが回ります')"
      role="img"
    />
    <figcaption
      v-if="!fill"
      class="font-num absolute top-2 left-2 rounded bg-white/85 px-2 py-0.5 text-xs font-bold text-slate-800"
    >
      {{ angleLabel(angles) }}
    </figcaption>
    <p v-if="failed" class="absolute inset-0 grid place-items-center text-sm text-slate-600">
      {{ t('この端末では 3D を表示できません。') }}
    </p>
  </figure>
</template>
