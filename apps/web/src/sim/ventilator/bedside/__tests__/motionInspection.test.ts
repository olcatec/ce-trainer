import { describe, expect, it } from 'vitest'
import type { View } from '../../types'
import {
  bedsideEntries,
  isAbnormal,
  siteActions,
  siteStage,
  type InspectResult
} from '../inspection'
import { easePose, latestPose, poseFrom, PMUS_CHANNEL, VOLUME_CHANNEL } from '../motion'

describe('人形の動きはチャンネル 2(換気量)と 5(吸気努力)から決まる', () => {
  it('送気で胸が上がり、努力が無ければお腹と首は小さい', () => {
    const pose = poseFrom(500, 0)
    expect(pose.chest).toBeGreaterThan(0.5)
    expect(pose.neck).toBe(0)
    expect(pose.abdomen).toBeLessThan(pose.chest)
  })

  it('強い努力で送気が無ければ、胸がへこんでお腹と首が動く(シーソー・無効努力)', () => {
    const pose = poseFrom(0, 15)
    expect(pose.chest).toBeLessThan(0)
    expect(pose.abdomen).toBeGreaterThan(0.5)
    expect(pose.neck).toBe(1)
  })

  it('届いた波形の最後の点を使う(7 チャンネル)', () => {
    const samples = new Float32Array(14)
    samples[VOLUME_CHANNEL] = 600
    samples[7 + VOLUME_CHANNEL] = 0
    samples[7 + PMUS_CHANNEL] = 15
    expect(latestPose(samples, 7)).toEqual(poseFrom(0, 15))
    expect(latestPose(new Float32Array(0), 7)).toBeNull()
  })

  it('なめらかに寄せる', () => {
    const half = easePose({ chest: 0, abdomen: 0, neck: 0 }, { chest: 1, abdomen: 1, neck: 1 }, 0.5)
    expect(half.chest).toBeCloseTo(0.5)
  })
})

function _view(over: Partial<View>): View {
  return {
    tick: 30_000,
    finished: false,
    inspect_sites: ['exp_limb', 'cuff_pilot', 'tube_depth'],
    bedside: null,
    bedside_results: [],
    ...over
  } as View
}

describe('点検の流れの状態', () => {
  it('未点検 → 点検中 → 異常 → 直している → 直した', () => {
    expect(siteStage(_view({}), 'exp_limb')).toBe('unchecked')
    expect(siteActions(_view({}), 'exp_limb')).toEqual({ inspect: true, fix: false })
    const running = _view({
      bedside: { action: { type: 'inspect', site: 'exp_limb' }, started_tick: 1, done_tick: 10_001 }
    })
    expect(siteStage(running, 'exp_limb')).toBe('inspecting')
    // ほかの操作が進んでいる間は、どこも押せない
    expect(siteActions(running, 'cuff_pilot')).toEqual({ inspect: false, fix: false })
    const found = [
      {
        type: 'inspect',
        tick: 10_001,
        site: 'exp_limb',
        status: 'water',
        value: null,
        reference: null
      }
    ]
    expect(siteStage(_view({ bedside_results: found }), 'exp_limb')).toBe('abnormal')
    expect(siteActions(_view({ bedside_results: found }), 'exp_limb')).toEqual({
      inspect: true,
      fix: true
    })
    const fixing = _view({
      bedside_results: found,
      bedside: {
        action: { type: 'fix', site: 'exp_limb' },
        started_tick: 11_000,
        done_tick: 21_000
      }
    })
    expect(siteStage(fixing, 'exp_limb')).toBe('fixing')
    const fixed = [...found, { type: 'fix', tick: 21_000, site: 'exp_limb', changed: true }]
    expect(siteStage(_view({ bedside_results: fixed }), 'exp_limb')).toBe('fixed')
    expect(bedsideEntries(_view({ bedside_results: fixed }))).toHaveLength(2)
  })

  it('カフ圧は 20 cmH2O 未満を異常、チューブの深さは始めの値と違えば異常', () => {
    const cuff = (value: number): InspectResult => ({
      type: 'inspect',
      tick: 0,
      site: 'cuff_pilot',
      status: 'value',
      value,
      reference: null
    })
    expect(isAbnormal(cuff(800))).toBe(true)
    expect(isAbnormal(cuff(2000))).toBe(false)
    const depth = { ...cuff(230), site: 'tube_depth' as const, reference: 220 }
    expect(isAbnormal(depth)).toBe(true)
    expect(isAbnormal({ ...depth, value: 220 })).toBe(false)
    expect(isAbnormal({ ...cuff(0), site: 'exp_limb', status: 'normal' })).toBe(false)
  })

  it('点検と直す以外の結果(吸引・診察)は一覧に入れない', () => {
    const view = _view({ bedside_results: [{ type: 'suction', tick: 1, secretion: 'none' }] })
    expect(bedsideEntries(view)).toEqual([])
  })
})
