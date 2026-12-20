import { describe, expect, it } from 'vitest'
import { baseState, type VirtualState } from '../explore/heartState'
import {
  groupDiffers,
  groupSummary,
  PANEL_GROUPS,
  panelGroups,
  type PanelGroup
} from '../explore/panelGroups'
import { PRESET_CATEGORIES, presetById, presetState, PRESETS } from '../explore/presets'
import type { Translate } from '../screen/actions'

/** 文言はキーのまま、{name} だけ埋める */
const t: Translate = (key, params = {}) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`))

const _with = (change: (state: VirtualState) => void): VirtualState => {
  const state = baseState()
  change(state)
  return state
}

const _differing = (state: VirtualState): PanelGroup[] =>
  PANEL_GROUPS.map(group => group.id).filter(group => groupDiffers(group, state))

describe('心臓の状態の分類', () => {
  it('心房リードが無ければ、心房リードの分類を出さない', () => {
    expect(panelGroups(true).map(group => group.id)).toContain('leadA')
    expect(panelGroups(false).map(group => group.id)).not.toContain('leadA')
  })

  it('正常の心臓は、どの分類も正常と違わない', () => {
    expect(_differing(baseState())).toEqual([])
  })

  it('正常の心臓の要約', () => {
    const state = baseState()
    expect(groupSummary('sinus', state, t)).toBe('洞調律 70 /分')
    expect(groupSummary('av', state, t)).toBe(`ブロックなし ・ ${state.heart.avConductionMs} ms`)
    expect(groupSummary('pvc', state, t)).toBe('なし')
    expect(groupSummary('leadV', state, t)).toBe('閾値 0.62 V ・ R 波 9 mV')
    expect(groupSummary('preset', state, t)).toBe('なし')
    expect(groupSummary('preset', state, t, '洞徐脈')).toBe('洞徐脈')
  })

  it('使っていない項目は、正常と比べない', () => {
    // 洞停止が無ければ、停止の長さは違っても正常のまま
    expect(_differing(_with(s => (s.heart.pauseMs = 5000)))).toEqual([])
    // 期外収縮が無ければ、連結期は違っても正常のまま
    expect(_differing(_with(s => (s.heart.pvcCouplingMs = 900)))).toEqual([])
    // 心房リードの PVC の R 波は使わない
    expect(_differing(_with(s => (s.leads.a.pvcWaveUv = 1)))).toEqual([])
    // 期外収縮を出すと、心室期外収縮の分類だけが違う
    expect(_differing(_with(s => (s.heart.pvcMode = 'every')))).toEqual(['pvc'])
  })

  it('房室ブロックと期外収縮の要約', () => {
    const wenckebach = _with(s => {
      s.heart.avBlock = 'wenckebach'
      s.heart.blockEvery = 4
    })
    expect(groupSummary('av', wenckebach, t)).toBe('Wenckebach ・ 4 拍に 1 拍抜ける')
    const bigeminy = _with(s => {
      s.heart.pvcMode = 'every'
      s.heart.pvcEvery = 2
      s.heart.pvcCouplingMs = 500
    })
    expect(groupSummary('pvc', bigeminy, t)).toBe('二段脈 ・ 連結期 500 ms')
    const random = _with(s => {
      s.heart.pvcMode = 'random'
      s.heart.pvcPercent = 25
    })
    expect(groupSummary('pvc', random, t)).toMatch(/^拍の 25 % ・ 連結期 \d+ ms$/)
  })

  it('完全房室ブロックのプリセットは、房室伝導が正常と違う', () => {
    const preset = presetById('cavb')
    expect(preset).toBeDefined()
    const state = presetState(preset)
    expect(groupDiffers('av', state)).toBe(true)
    expect(groupSummary('av', state, t)).toBe('完全房室ブロック')
  })

  it('正常洞調律以外のプリセットは、どれかの分類が正常と違う', () => {
    for (const preset of PRESETS) {
      // 機器の設定だけを変えるプリセットは、心臓・リードが正常のまま
      if (preset.id === 'normal' || (preset.heart === undefined && preset.leads === undefined))
        continue
      const differing = _differing(presetState(preset))
      expect(differing.length, preset.id).toBeGreaterThan(0)
      for (const group of PANEL_GROUPS)
        expect(groupSummary(group.id, presetState(preset), t), preset.id).not.toBe('')
    }
  })
})

describe('プリセットの分類', () => {
  it('どのプリセットも、病態・事象の同じ側の分類に入り、空の分類は無い', () => {
    for (const preset of PRESETS) {
      const category = PRESET_CATEGORIES.find(item => item.id === preset.category)
      expect(category?.group, preset.id).toBe(preset.group)
    }
    for (const category of PRESET_CATEGORIES)
      expect(
        PRESETS.some(preset => preset.category === category.id),
        category.id
      ).toBe(true)
  })
})
