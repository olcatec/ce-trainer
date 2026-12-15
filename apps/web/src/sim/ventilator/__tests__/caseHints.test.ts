import { beforeAll, describe, expect, it } from 'vitest'
import { VentilatorEngine } from '../engine'
import { parseVentScenarioDoc, predictedBodyWeightKg } from '../scenarioDoc'
import { loadVentilatorCore, scenarioJson } from './coreFixture'

beforeAll(() => {
  loadVentilatorCore()
})

const _CASES = Array.from({ length: 28 }, (_, i) => `vt-${String(i + 1).padStart(3, '0')}`)
/**
 * 始めから鳴らすアラームが無い症例。始めのアラームは、現場で妥当な上下限で鳴るものだけ(2026-12-16 オーナー指示)。
 * - 設定そのものが間違っている症例(vt-002・003・005・006・015)は、上下限を今の設定のすぐ外に置くのが作法なので鳴らない
 * - vt-007 は気管支攣縮の急変が開始の後に起きる(気道内圧の上限は吸気を打ち切って症例の動きを変えるので詰めない)
 * - PSV の吸気の終わりが早い・遅い(vt-013・014)は、上下限を外れる量の差が無い(吸気時間だけが変わる)
 * - 機器・回路の異常が開始の後に進む症例(vt-025〜028)は、異常が進んでから鳴る
 */
const _NO_START_ALARM = new Set([
  'vt-002',
  'vt-003',
  'vt-005',
  'vt-006',
  'vt-007',
  'vt-013',
  'vt-014',
  'vt-015',
  'vt-025',
  'vt-026',
  'vt-027',
  'vt-028'
])

describe('症例の手助け(2026-12-15 オーナー指示)', () => {
  it('予測体重はコアと同じ式', () => {
    expect(predictedBodyWeightKg('male', 170)).toBe(66)
    expect(predictedBodyWeightKg('female', 155)).toBe(47.9)
  })

  for (const id of _CASES) {
    it(`${id}: 患者の年齢・実体重・経過がある`, () => {
      const patient = parseVentScenarioDoc(scenarioJson(id)).patient
      expect(patient).not.toBeNull()
      expect(patient!.ageYears).toBeGreaterThanOrEqual(18)
      expect(patient!.weightKg).toBeGreaterThan(30)
      expect(patient!.course.length).toBeGreaterThan(10)
    })
  }

  for (const id of _CASES.filter(id => !_NO_START_ALARM.has(id))) {
    it(`${id}: 何もしなければ 1 分以内にアラームが鳴っている`, () => {
      const engine = new VentilatorEngine(scenarioJson(id), '1')
      let rang = false
      for (let ms = 0; ms < 75000 && !rang; ms += 1000) {
        engine.step(1000)
        rang = engine.view().alarms.length > 0
      }
      engine.free()
      expect(rang).toBe(true)
    })
  }
})
