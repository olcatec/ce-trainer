/** 波形の線を描く。左から右へ描き進め、右端で左へ戻る(StripView.ts) */
import type { Graphics } from 'pixi.js'
import { LAYOUT } from './theme'
import type { StripChannel } from './StripView'

const _WINDOW = LAYOUT.windowMs
/** 波形を描くときにまとめる刻みの数 */
const _BUCKET = 4

/** 波形を描く長さと、1 px に当たる時間 */
export interface TraceSpan {
  /** 画面の幅に当たる時間(ms) */
  window: number
  /** 描く長さ(消去の帯を除く。ms) */
  visible: number
  /** 1 px に当たる時間(ms)。遅いペーパースピードでは、まとめる刻みを増やす */
  msPerPx: number
}

/**
 * `channels` は描くレーンを上から並べたもの。`laneHeights` はその高さ。`buffers` はチャンネルの元の並びのまま。
 * `buffers` は刻みを長さで割った余りの位置に値を持つ。
 * `ecgPxPerMv` を渡すと、体表心電図をその感度(実寸の mm/mV)で描き、レーンからはみ出す所は切る。
 * 渡さなければ、チャンネルの scaleMv がレーンの半分に収まる大きさで描く
 */
export function drawTraces(
  g: Graphics,
  channels: StripChannel[],
  buffers: Float32Array[],
  laneHeights: readonly number[],
  latest: number,
  x: (tick: number) => number,
  order: StripChannel[] = channels,
  span: TraceSpan = {
    window: _WINDOW,
    visible: _WINDOW - LAYOUT.eraseGapMs,
    msPerPx: _WINDOW / 1000
  },
  ecgPxPerMv: number | null = null
): void {
  const start = Math.ceil(Math.max(0, latest - span.visible) / _BUCKET) * _BUCKET
  // 1 px に 2 点ほどになるよう、まとめる刻みを増やす(4 の倍数)
  const bucket = Math.max(_BUCKET, _BUCKET * Math.floor(span.msPerPx / (2 * _BUCKET)))
  let top = 0
  channels.forEach((channel, lane) => {
    const laneHeight = laneHeights[lane] ?? 0
    const mid = top + laneHeight / 2
    top += laneHeight
    const buffer = buffers[order.indexOf(channel)]
    if (!buffer) return
    const physical = ecgPxPerMv !== null && channel.index === 0
    const gain = physical ? ecgPxPerMv : (laneHeight * 0.42) / channel.scaleMv
    const range = physical ? (laneHeight * 0.48) / gain : channel.scaleMv
    let begun = false
    for (let tick = start; tick < latest; tick += bucket) {
      // 左端へ戻るところで線を切る(前の周の右端と結ばない)
      if (tick % span.window < bucket) begun = false
      // まとめた刻みの中でいちばん振れの大きい値を使う(細いスパイクを落とさない)
      let peak = 0
      for (let i = tick; i < Math.min(tick + bucket, latest); i++) {
        const value = buffer[i % buffer.length] ?? 0
        if (Math.abs(value) > Math.abs(peak)) peak = value
      }
      const limited = Math.max(-range, Math.min(range, peak))
      const y = mid - limited * gain
      if (begun) g.lineTo(x(tick), y)
      else g.moveTo(x(tick), y)
      begun = true
    }
    g.stroke({ width: 1.8, color: channel.color })
  })
}
