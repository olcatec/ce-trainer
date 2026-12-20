/** 波形の線を描く。左から右へ描き進め、右端で左へ戻る(StripView.ts) */
import type { Graphics } from 'pixi.js'
import { LAYOUT } from './theme'
import type { StripChannel } from './StripView'

const _WINDOW = LAYOUT.windowMs
/** 波形を描くときにまとめる刻みの数 */
const _BUCKET = 4

/**
 * `channels` は描くレーンを上から並べたもの。`buffers` はチャンネルの元の並びのまま。
 * `span` は画面の幅に当たる時間と、描く長さ(消去の帯を除く)。`buffers` は刻みを長さで割った余りの位置に値を持つ
 */
export function drawTraces(
  g: Graphics,
  channels: StripChannel[],
  buffers: Float32Array[],
  laneHeight: number,
  latest: number,
  x: (tick: number) => number,
  order: StripChannel[] = channels,
  span: { window: number; visible: number } = {
    window: _WINDOW,
    visible: _WINDOW - LAYOUT.eraseGapMs
  }
): void {
  const start = Math.ceil(Math.max(0, latest - span.visible) / _BUCKET) * _BUCKET
  // 遅いペーパースピードでは 1 px に入る刻みが多いので、まとめる刻みを増やす
  const bucket = Math.max(_BUCKET, _BUCKET * Math.floor(span.window / LAYOUT.windowMs))
  channels.forEach((channel, lane) => {
    const buffer = buffers[order.indexOf(channel)]
    if (!buffer) return
    const mid = (lane + 0.5) * laneHeight
    const gain = (laneHeight * 0.42) / channel.scaleMv
    let begun = false
    for (let tick = start; tick < latest; tick += bucket) {
      // 左端へ戻るところで線を切る(前の周の右端と結ばない)
      if (tick % span.window < bucket) begun = false
      // 4 ms の中でいちばん振れの大きい値を使う(細いスパイクを落とさない)
      let peak = 0
      for (let i = tick; i < Math.min(tick + bucket, latest); i++) {
        const value = buffer[i % buffer.length] ?? 0
        if (Math.abs(value) > Math.abs(peak)) peak = value
      }
      const limited = Math.max(-channel.scaleMv, Math.min(channel.scaleMv, peak))
      const y = mid - limited * gain
      if (begun) g.lineTo(x(tick), y)
      else g.moveTo(x(tick), y)
      begun = true
    }
    g.stroke({ width: 1.8, color: channel.color })
  })
}
