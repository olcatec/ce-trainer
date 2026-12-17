<script setup lang="ts">
/**
 * クイック判定の波形: 先に録った見どころ(quick/clip.ts)を、通常版と同じ波形とマーカーの画面(StripView)で
 * 実時間の掃引で繰り返し流す。最初に 1 画面分(6 秒)をまとめて描き、開いたらすぐに波形が見えるようにする。
 * 捕捉の成否は出さない(通常版と同じ)。WebGL のコンテキストはこの 1 つだけ
 */
import type { Application } from 'pixi.js'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useT } from '@/i18n'
import { createPixiApp, fitResolution } from '@/sim/pacemaker/screen/viewportFit'
import { StripView, type StripChannel } from '@/sim/pacemaker/screen/StripView'
import { LAYOUT, THEME } from '@/sim/pacemaker/screen/theme'
import type { SimEvent } from '@/sim/pacemaker/types'

const props = defineProps<{
  samples: Float32Array
  events: SimEvent[]
  /** 1 刻みあたりの値の数 */
  channels: number
  /** 流し始める刻み(録った波形の中の位置) */
  fromTick: number
  atrialLead: boolean
}>()

const t = useT()
const canvas = ref<HTMLCanvasElement | null>(null)
const failed = ref(false)

/**
 * 論理の大きさ。スマホ(幅 640 px 未満)は幅を詰め、波形の線・名前・マーカーを大きく見せる
 * (画面の幅に当たる時間は同じ 6 秒。開いたときの幅で決める)
 */
const _compact = window.matchMedia('(max-width: 639px)').matches
const WIDTH = _compact ? 640 : 1200
const LANE = _compact ? 104 : 96
const MARKER = 68
const height = (props.atrialLead ? 3 : 2) * LANE + MARKER
/** 1 回の描画で進める刻みの上限(タブを戻したときに一気に進めない) */
const _MAX_STEP = 400

let _app: Application | null = null
let _strip: StripView | null = null
let _observer: ResizeObserver | null = null
let _disposed = false
/** 録った波形の中の、次に流す位置 */
let _pos = 0
/** 画面の刻み(繰り返しても増え続ける) */
let _out = 0
let _last = 0
let _due = 0

const _total = () => Math.floor(props.samples.length / props.channels)

/** 録った波形の [_pos, _pos + count) を画面に足す。終わりまで行ったら流し始めに戻る */
function _feed(count: number): void {
  const strip = _strip
  if (!strip) return
  let left = count
  while (left > 0) {
    const end = Math.min(_total(), _pos + left)
    const n = end - _pos
    if (n <= 0) {
      _pos = props.fromTick
      continue
    }
    const offset = _out - _pos
    const events = props.events
      .filter(event => event.tick >= _pos && event.tick < end)
      .map(event => ({ ...event, tick: event.tick + offset }))
    strip.push(
      _out + n,
      props.samples.subarray(_pos * props.channels, end * props.channels),
      props.channels,
      events
    )
    _out += n
    _pos = end
    left -= n
    if (_pos >= _total()) _pos = props.fromTick
  }
}

function _fit(): void {
  if (_app && canvas.value) fitResolution(_app, canvas.value.clientWidth, { width: WIDTH, height })
}

onMounted(async () => {
  if (!canvas.value) return
  try {
    const app = await createPixiApp(canvas.value, { width: WIDTH, height })
    if (_disposed) {
      app.destroy({ removeView: false }, { children: true })
      return
    }
    _app = app
    const channels: StripChannel[] = [
      { index: 0, label: t('体表心電図'), color: THEME.ecg, scaleMv: 2 },
      ...(props.atrialLead
        ? [{ index: 1, label: t('心房 心内心電図'), color: THEME.egm, scaleMv: 6 }]
        : []),
      { index: 2, label: t('心室 心内心電図'), color: THEME.egm, scaleMv: 12 }
    ]
    _strip = new StripView(
      WIDTH,
      height,
      channels,
      (value: number) => t('{value} /分', { value }),
      t('フリーズ中')
    )
    _strip.setConnected(true)
    _strip.setIntervalChamber('v')
    app.stage.addChild(_strip)
    _pos = props.fromTick
    // 開いたらすぐ見えるように、1 画面分(消去の帯を除く)をまとめて描く
    _feed(LAYOUT.windowMs - LAYOUT.eraseGapMs * 2)
    _strip.redraw()
    _last = performance.now()
    app.ticker.add(() => {
      const now = performance.now()
      _due += Math.min(now - _last, _MAX_STEP)
      _last = now
      const ticks = Math.floor(_due)
      if (ticks <= 0) return
      _due -= ticks
      _feed(ticks)
      _strip?.redraw()
    })
    _observer = new ResizeObserver(_fit)
    _observer.observe(canvas.value)
    _fit()
  } catch {
    failed.value = true
  }
})

onBeforeUnmount(() => {
  _disposed = true
  _observer?.disconnect()
  _app?.destroy({ removeView: false }, { children: true })
  _app = null
  _strip = null
})
</script>

<template>
  <div class="overflow-hidden rounded-xl bg-[#050912]" data-testid="pmq-strip">
    <canvas
      ref="canvas"
      class="block h-auto w-full"
      :style="{ aspectRatio: `${WIDTH} / ${height}` }"
      role="img"
      :aria-label="t('体表心電図・心内心電図とマーカーの波形(繰り返し再生)')"
    />
    <p v-if="failed" class="px-4 py-3 text-sm text-red-200">
      {{ t('波形を表示できませんでした。') }}
    </p>
  </div>
</template>
