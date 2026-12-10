/** 波形の線を描く。左から右へ描き進め、右端で左へ戻る(StripView.ts) */
import type { Graphics } from 'pixi.js'
import { LAYOUT } from './theme'
import type { StripChannel } from './StripView'

const _WINDOW = LAYOUT.windowMs
const _VISIBLE = _WINDOW - LAYOUT.eraseGapMs
/** 波形を描くときにまとめる刻みの数 */
const _BUCKET = 4

/** `channels` は描くレーンを上から並べたもの。`buffers` はチャンネルの元の並びのまま */
export function drawTraces(
  g: Graphics,
  channels: StripChannel[],
  buffers: Float32Array[],
  laneHeight: number,
  latest: number,
  x: (tick: number) => number,
  order: StripChannel[] = channels
): void {
  const start = Math.ceil(Math.max(0, latest - _VISIBLE) / _BUCKET) * _BUCKET
  channels.forEach((channel, lane) => {
    const buffer = buffers[order.indexOf(channel)]
    if (!buffer) return
    const mid = (lane + 0.5) * laneHeight
    const gain = (laneHeight * 0.42) / channel.scaleMv
    let begun = false
    for (let tick = start; tick < latest; tick += _BUCKET) {
      // 左端へ戻るところで線を切る(前の周の右端と結ばない)
      if (tick % _WINDOW === 0) begun = false
      // 4 ms の中でいちばん振れの大きい値を使う(細いスパイクを落とさない)
      let peak = 0
      for (let i = tick; i < Math.min(tick + _BUCKET, latest); i++) {
        const value = buffer[i % _WINDOW] ?? 0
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
