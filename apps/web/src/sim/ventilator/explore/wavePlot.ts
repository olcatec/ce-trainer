import { t } from '@/i18n'
import type { WaveWindow } from './lungHistory'

const _lanes = [
  { name: t('気道内圧'), unit: 'cmH₂O', min: 0, max: 40, color: '#facc15' },
  { name: t('流量'), unit: 'L/min', min: -100, max: 100, color: '#38bdf8' },
  { name: t('換気量'), unit: 'mL', min: 0, max: 800, color: '#b8a2ff' }
]

/** 基本の目盛りを共通にし、手動調整で外れる場合だけ広げる。 */
export function waveAxes({ samples, stride }: Pick<WaveWindow, 'samples' | 'stride'>) {
  return _lanes.map((lane, channel) => {
    let max = lane.max
    let min = lane.min
    const step = lane.max / 2
    for (let i = channel; i < samples.length; i += stride) {
      const value = samples[i]!
      if (value > max) max = Math.ceil(value / step) * step
      if (value < min - 0.5) min = Math.floor(value / step) * step
    }
    if (channel === 1) {
      max = Math.max(max, -min)
      min = -max
    }
    return { ...lane, min, max }
  })
}

export function drawWaves(
  canvas: HTMLCanvasElement,
  wave: WaveWindow,
  index: number,
  axes: ReturnType<typeof waveAxes>
): void {
  const ctx = canvas.getContext('2d')
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (!ctx || !width || !height) return
  const scale = window.devicePixelRatio || 1
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale)
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const small = width < 460
  const left = small ? 87 : 124
  const w = width - left - 14
  const row = (height - 19) / 3
  const { samples, stride, durationMs, changeAgeMs } = wave
  const n = samples.length / stride
  const x = (i: number) => left + (w * i) / (n - 1)
  const text = (
    label: string,
    px: number,
    py: number,
    size: number,
    color: string,
    align: CanvasTextAlign = 'left'
  ) => {
    ctx.fillStyle = color
    ctx.font = `500 ${size}px system-ui, sans-serif`
    ctx.textAlign = align
    ctx.fillText(label, px, py)
  }

  for (const [channel, lane] of axes.entries()) {
    const top = channel * row + 7
    const h = row - 14
    const y = (v: number) => top + (h * (lane.max - v)) / (lane.max - lane.min)
    text(lane.name, 0, top + h / 2, small ? 12 : 15, lane.color)
    text(lane.unit, 0, top + h / 2 + 15, small ? 10 : 12, '#b3c8de')
    const divisions = small ? 4 : 6
    for (let s = 0; s <= divisions; s++) {
      const pos = left + (w * s) / divisions
      ctx.fillStyle = '#233552'
      ctx.fillRect(pos, top, 1, h)
      if (channel === 2) {
        const value = String((durationMs * (s - divisions)) / (divisions * 1000))
        const end = s === divisions
        text(
          end ? value + ' s' : value,
          end ? width - 1 : pos,
          height - 3,
          12,
          '#b3c8de',
          end ? 'right' : 'center'
        )
      }
    }
    for (const tick of new Set([lane.min, 0, lane.max])) {
      ctx.fillStyle = tick === 0 ? '#52657d' : '#233552'
      ctx.fillRect(left, y(tick), w, 1)
      text(String(tick), left - 5, y(tick) + 4, small ? 10 : 12, '#b3c8de', 'right')
    }
    ctx.beginPath()
    for (let i = 0; i < n; i++) ctx.lineTo(x(i), y(samples[i * stride + channel]!))
    ctx.strokeStyle = lane.color
    ctx.lineWidth = small ? 1.6 : 2.2
    ctx.stroke()
    if (changeAgeMs !== null && changeAgeMs <= durationMs) {
      const px = left + w * (1 - changeAgeMs / durationMs)
      ctx.strokeStyle = '#fb923c'
      ctx.lineWidth = 2
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(px, top)
      ctx.lineTo(px, top + h)
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.fillStyle = '#5eead4'
    ctx.fillRect(x(index), top, 1.5, h)
    ctx.beginPath()
    ctx.arc(x(index), y(samples[index * stride + channel]!), small ? 3 : 4, 0, 2 * Math.PI)
    ctx.fillStyle = '#fff'
    ctx.fill()
  }
}
