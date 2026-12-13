import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { numericsAt, phaseOf, signalAt, type SignalId } from '../fakeSignals'
import { DurationMeter, RateMeter } from '../rateMeter'
import {
  DEFAULT_SPIKE_MODE,
  formatElapsed,
  formatSpikeReport,
  pixiConfigOf,
  type SpikeReport
} from '../spikeReport'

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

describe('描画の時間の計測', () => {
  it('初めのコマを飛ばして、平均と最大を出す', () => {
    const meter = new DurationMeter(2)
    for (const ms of [50, 40, 1, 2, 3.004]) meter.add(ms)
    expect(meter.summary()).toEqual({ frames: 3, skipped: 2, avgMs: 2, maxMs: 3 })
    meter.clear()
    meter.add(4)
    expect(meter.summary()).toEqual({ frames: 1, skipped: 2, avgMs: 4, maxMs: 4 })
  })
})

describe('方式 E', () => {
  it('ページを開いたときは E で、PixiJS は canvas', () => {
    expect(DEFAULT_SPIKE_MODE).toBe('pixiCanvas')
    expect(pixiConfigOf('pixiCanvas')).toBe('canvas')
    expect(pixiConfigOf('keep')).toBe('auto')
    expect(pixiConfigOf('threeOnly')).toBe('off')
    expect(pixiConfigOf('pixiWebgl')).toBe('webgl')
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
    pixi: {
      summary: rate,
      lost: 0,
      restored: 0,
      resolution: 2,
      width: 1440,
      height: 1600,
      config: 'auto',
      renderer: 'webgl(type 1)・WebGL 1',
      failed: '',
      renderMs: { frames: 100, skipped: 60, avgMs: 1.23, maxMs: 8.5 },
      webglBlocked: 0
    },
    three: {
      summary: rate,
      lost: 1,
      restored: 1,
      created: 90,
      gpu: '',
      shadows: true,
      reason: '',
      attempts: [],
      probe: null
    },
    contexts: {
      three: { webgl2: { ok: 0, failed: 6 }, webgl: { ok: 0, failed: 0 } },
      probe: { webgl2: { ok: 0, failed: 1 }, webgl: { ok: 1, failed: 0 } },
      other: { webgl2: { ok: 0, failed: 1 }, webgl: { ok: 2, failed: 0 } }
    },
    webgpu: false,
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
    expect(text).toContain('PixiJS の 1 フレームの描画時間: 平均 1.23 ms・最大 8.5 ms(100 コマ')
    expect(text).toContain(
      'WebGL のコンテキストを作った数: 合計 3(three.js 0・事前の確認 1・PixiJS など 2)'
    )
    expect(text).not.toMatch(/\{\w+\}/)
  })

  it('方式 E は canvas に固定と、事前の確認をしないことを出す', () => {
    const text = formatSpikeReport(
      {
        ...report,
        mode: 'pixiCanvas',
        pixi: { ...report.pixi, config: 'canvas', renderer: 'canvas(type 4)', webglBlocked: 1 },
        contexts: {
          three: { webgl2: { ok: 1, failed: 0 }, webgl: { ok: 0, failed: 0 } },
          probe: { webgl2: { ok: 0, failed: 0 }, webgl: { ok: 0, failed: 0 } },
          other: { webgl2: { ok: 0, failed: 0 }, webgl: { ok: 0, failed: 0 } }
        }
      },
      t
    )
    expect(text).toContain('E(PixiJS を canvas で描き、WebGL は three.js だけ)')
    expect(text).toContain(
      'PixiJS のレンダラー: canvas(type 4)・指定: canvas に固定(WebGL を使わない)'
    )
    expect(text).toContain('事前の確認: しない(方式 E は three.js が作れなかったときだけ)')
    expect(text).toContain('PixiJS が裏で WebGL を取ろうとして止めた: 1 回')
    expect(text).toContain('合計 1(three.js 1・事前の確認 0・PixiJS など 0)')
    expect(text).not.toMatch(/\{\w+\}/)
  })

  it('three.js が作れなければ、理由・作り方の試し・事前の確認・作ったコンテキストの数を出す', () => {
    const probeFail = {
      ok: false,
      status: 'Web page caused context loss and was blocked',
      error: '',
      maxTextureSize: 0,
      attributes: '',
      version: '',
      gpu: ''
    }
    const text = formatSpikeReport(
      {
        ...report,
        mode: 'threeOnly',
        pixi: { ...report.pixi, config: 'off' },
        three: {
          ...report.three,
          created: 0,
          shadows: false,
          reason: 'Error: THREE.WebGLRenderer: Error creating WebGL context.',
          attempts: [
            {
              label: 'antialias:true',
              ok: false,
              error: 'Error: THREE.WebGLRenderer: Error creating WebGL context.',
              status: null
            },
            { label: 'antialias:false', ok: false, error: 'Error: x', status: '' }
          ],
          probe: {
            webgl2: probeFail,
            webgl: {
              ok: true,
              status: null,
              error: '',
              maxTextureSize: 4096,
              attributes: 'alpha=true antialias=true',
              version: 'WebGL 1.0',
              gpu: 'Mali-G52'
            }
          }
        }
      },
      t
    )
    expect(text).toContain('C(PixiJS を止めて three.js だけ)')
    expect(text).toContain(
      'three.js の失敗: Error: THREE.WebGLRenderer: Error creating WebGL context.'
    )
    expect(text).toContain('  1. antialias:true → 失敗: Error: THREE.WebGLRenderer')
    expect(text).toContain('statusMessage: (イベントなし)')
    expect(text).toContain('  2. antialias:false → 失敗: Error: x・statusMessage: (空)')
    expect(text).toContain(
      '事前の確認 webgl2: 取れない・statusMessage: Web page caused context loss and was blocked'
    )
    expect(text).toContain(
      '事前の確認 webgl: 取れた・MAX_TEXTURE_SIZE 4096・WebGL 1.0・GPU Mali-G52'
    )
    expect(text).toContain('PixiJS: 止めている(方式 C)')
    expect(text).toContain('three.js webgl2 0/6・webgl 0/0')
    expect(text).toContain('three.js の影(shadowMap): 使わない')
    expect(text).toContain('navigator.gpu: ない')
    expect(text).toContain('GPU: Mali-G52')
    expect(text).not.toMatch(/\{\w+\}/)
  })
})
