import { describe, expect, it } from 'vitest'
import {
  estimateMmPerCssPx,
  isPlausibleMmPerCssPx,
  loadCalibratedMmPerCssPx,
  saveCalibratedMmPerCssPx,
  SCREEN_SCALE_KEY,
  type ScreenInfo
} from '../explore/screenScale'
import { windowForPaperSpeed, windowForPhysical } from '../screen/speeds'

const phone = (over: Partial<ScreenInfo> = {}): ScreenInfo => ({
  shortCss: 390,
  devicePixelRatio: 3,
  coarse: true,
  apple: true,
  ...over
})

/** 実機の値(画素の数 ÷ 画素の密度 ÷ CSS の幅)との差の割合 */
const error = (estimate: number, actual: number) => Math.abs(estimate - actual) / actual

describe('画面の実寸の推定', () => {
  it('iPhone は倍率から(@3x の 6.1 インチ: 1170 px ÷ 460 ppi ÷ 390 pt)', () => {
    const actual = ((1170 / 460) * 25.4) / 390
    expect(error(estimateMmPerCssPx(phone()), actual)).toBeLessThan(0.02)
    // iPhone SE(@2x 326 ppi: 750 px ÷ 326 ppi ÷ 375 pt)
    const se = ((750 / 326) * 25.4) / 375
    expect(
      error(estimateMmPerCssPx(phone({ shortCss: 375, devicePixelRatio: 2 })), se)
    ).toBeLessThan(0.02)
  })

  it('Android のスマホは画面の幅を 67 mm とみなす(多くの機種で 1 割より小さい差)', () => {
    // Pixel 7(1080 px・416 ppi・411 CSS px)・Galaxy S23(1080 px・425 ppi・360 CSS px)
    const pixel = ((1080 / 416) * 25.4) / 411
    const galaxy = ((1080 / 425) * 25.4) / 360
    expect(error(estimateMmPerCssPx(phone({ apple: false, shortCss: 411 })), pixel)).toBeLessThan(
      0.1
    )
    expect(error(estimateMmPerCssPx(phone({ apple: false, shortCss: 360 })), galaxy)).toBeLessThan(
      0.1
    )
  })

  it('タブレットと PC', () => {
    expect(estimateMmPerCssPx(phone({ shortCss: 820, devicePixelRatio: 2 }))).toBeCloseTo(0.192)
    expect(estimateMmPerCssPx(phone({ shortCss: 744, devicePixelRatio: 2 }))).toBeCloseTo(0.156)
    expect(estimateMmPerCssPx(phone({ apple: false, shortCss: 800 }))).toBeCloseTo(0.185)
    const pc = { shortCss: 1080, devicePixelRatio: 1, coarse: false, apple: false }
    expect(estimateMmPerCssPx(pc)).toBeCloseTo(0.25)
    // Mac の Retina(ブラウザを 110 % にすると CSS の 1 px が大きくなる)
    expect(estimateMmPerCssPx({ ...pc, apple: true, devicePixelRatio: 2 })).toBeCloseTo(0.2)
    expect(estimateMmPerCssPx({ ...pc, apple: true, devicePixelRatio: 2.2 })).toBeCloseTo(0.22)
  })

  it('推定はどれも受け付ける範囲に入る', () => {
    for (const shortCss of [320, 360, 390, 430, 600, 768, 1024, 1440])
      for (const devicePixelRatio of [1, 1.5, 2, 3])
        for (const coarse of [true, false])
          for (const apple of [true, false])
            expect(
              isPlausibleMmPerCssPx(
                estimateMmPerCssPx({ shortCss, devicePixelRatio, coarse, apple })
              )
            ).toBe(true)
  })
})

describe('カードに合わせた値', () => {
  const memory = () => {
    const map = new Map<string, string>()
    return {
      map,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key)
    }
  }

  it('端末の画素あたりで覚え、拡大率を変えても合う', () => {
    const storage = memory()
    saveCalibratedMmPerCssPx(storage, 0.24, 1.5)
    expect(Number(storage.map.get(SCREEN_SCALE_KEY))).toBeCloseTo(0.16)
    expect(loadCalibratedMmPerCssPx(storage, 1.5)).toBeCloseTo(0.24)
    // ブラウザを 125 % にすると、CSS の 1 px は 1.25 倍の大きさ
    expect(loadCalibratedMmPerCssPx(storage, 1.875)).toBeCloseTo(0.3)
  })

  it('推定に戻す・おかしな値・保存できない端末', () => {
    const storage = memory()
    saveCalibratedMmPerCssPx(storage, 0.2, 2)
    saveCalibratedMmPerCssPx(storage, null, 2)
    expect(loadCalibratedMmPerCssPx(storage, 2)).toBeNull()
    storage.map.set(SCREEN_SCALE_KEY, 'abc')
    expect(loadCalibratedMmPerCssPx(storage, 2)).toBeNull()
    storage.map.set(SCREEN_SCALE_KEY, '5')
    expect(loadCalibratedMmPerCssPx(storage, 2)).toBeNull()
    expect(loadCalibratedMmPerCssPx(null, 2)).toBeNull()
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      }
    }
    expect(loadCalibratedMmPerCssPx(broken, 2)).toBeNull()
    expect(() => saveCalibratedMmPerCssPx(broken, 0.2, 2)).not.toThrow()
  })
})

describe('実寸の波形の幅', () => {
  it('スマホの縦画面(幅 64.6 mm)の 25 mm/s は 2.6 秒、12.5 mm/s は 5.2 秒', () => {
    // 論理の幅 480 を CSS の 390 px に広げ、CSS の 1 px が 0.1656 mm
    const pxPerMm = 480 / 390 / 0.1656
    expect(windowForPhysical(480, pxPerMm, 25)).toBeCloseTo(2583, -1)
    expect(windowForPhysical(480, pxPerMm, 12.5)).toBeCloseTo(5167, -1)
  })

  it('実寸にしないときは 25 mm/s で 6 秒', () => {
    expect(windowForPaperSpeed(25)).toBe(6000)
    expect(windowForPaperSpeed(50)).toBe(3000)
  })
})
