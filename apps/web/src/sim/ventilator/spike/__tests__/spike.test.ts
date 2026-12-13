import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { numericsAt, phaseOf, signalAt, type SignalId } from '../fakeSignals'
import { RateMeter } from '../rateMeter'
import { formatElapsed, formatSpikeReport, type SpikeReport } from '../spikeReport'

const IDS: SignalId[] = ['ecg', 'art', 'pleth', 'co2', 'paw', 'flow', 'volume']

describe('描画の試作の仮の波形', () => {
  it('周期の中の位置は負の時間でも 0〜1 未満', () => {
    expect(phaseOf(-0.2, 0.8)).toBeCloseTo(0.75)
    expect(phaseOf(1.6, 0.8)).toBeCloseTo(0)
  })

  it('どの波形も帯の中(-1〜1)に収まる', () => {
    for (const id of IDS) {
      for (let ms = -2000; ms < 12_000; ms += 7) {
        const value = signalAt(id, ms / 1000)
        expect(Math.abs(value)).toBeLessThanOrEqual(1)
      }
    }
  })

  it('流量は吸気で正、呼気で負', () => {
    expect(signalAt('flow', 0.5)).toBeGreaterThan(0)
    expect(signalAt('flow', 1.5)).toBeLessThan(0)
  })

  it('数値の平均血圧は収縮期と拡張期から出す', () => {
    const values = numericsAt(3.3)
    expect(values.mean).toBe(Math.round((values.systolic + 2 * values.diastolic) / 3))
  })
})

describe('fps の計測', () => {
  it('止めていた間隔は数えない', () => {
    const meter = new RateMeter(1000 / 30)
    for (let i = 0; i < 31; i++) meter.add(i * 33.3)
    // 5 秒止めてから、また 30 fps で 1 秒
    for (let i = 0; i < 31; i++) meter.add(6000 + i * 33.3)
    const s = meter.summary()
    expect(s.frames).toBe(62)
    expect(s.fps).toBeCloseTo(30, 0)
    expect(s.activeSeconds).toBeCloseTo(2, 1)
    expect(s.longFrames).toBe(0)
    expect(s.minWindowFps).toBeNull()
  })

  it('遅れたコマと 10 秒ごとの最低を数える', () => {
    const meter = new RateMeter(1000 / 30)
    let now = 0
    for (let i = 0; i < 400; i++) {
      now += i === 100 ? 200 : 33.3
      meter.add(now)
    }
    const s = meter.summary()
    expect(s.longFrames).toBe(1)
    expect(s.worstMs).toBe(200)
    expect(s.minWindowFps).not.toBeNull()
    expect(meter.current(now)).toBe(31)
  })
})

describe('結果の文', () => {
  const rate = {
    frames: 10,
    activeSeconds: 1,
    fps: 30,
    minWindowFps: null,
    longFrames: 0,
    worstMs: 40
  }
  const report: SpikeReport = {
    mode: 'discard',
    elapsedS: 1805,
    autoSeconds: 10,
    tabSwitches: 180,
    hidden: { count: 0, seconds: 0 },
    pixi: { summary: rate, lost: 0, restored: 0, resolution: 2, width: 1440, height: 1600 },
    three: { summary: rate, lost: 1, restored: 1, created: 90, gpu: '' },
    heap: null,
    viewport: '390×844 @3',
    userAgent: 'test'
  }

  it('経過は分:秒', () => {
    expect(formatElapsed(1805)).toBe('30:05')
    expect(formatElapsed(-3)).toBe('0:00')
  })

  it('方式・回数・喪失を出し、画面を離れていなければその行を出さない', () => {
    const text = formatSpikeReport(report, t)
    expect(text).toContain('B(捨てて作り直す)')
    expect(text).toContain('30:05')
    expect(text).toContain('10 秒ごと')
    expect(text).toContain('three.js 1 回(戻った 1)')
    expect(text).toContain('JS のヒープ: (取れない)')
    expect(text).not.toContain('画面を離れた')
    expect(text).not.toMatch(/\{\w+\}/)
  })
})
