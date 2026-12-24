import { beforeAll, describe, expect, it } from 'vitest'
import { settingsSpec } from '../../engine'
import { loadVentilatorCore } from '../../__tests__/coreFixture'
import type { SettingsSpec, VentMode } from '../../types'
import { MIN_TOUCH, ventLayout } from '../layout'
import { visibleFields } from '../panelFields'
import { groupSettings, layoutSettings, settingGroupOf } from '../settingsGroups'

let spec: SettingsSpec

beforeAll(() => {
  loadVentilatorCore()
  spec = settingsSpec()
})

/** モードの項目(モードの選択を先頭に。PanelModel.items('settings') と同じ並び) */
function _fields(mode: VentMode, nppvType = 'ST'): string[] {
  return ['mode', ...visibleFields(spec, mode, nppvType).map(f => f.field)]
}

const _CASES: Array<[VentMode, string]> = [
  ['VCV', ''],
  ['PCV', ''],
  ['PSV', ''],
  ['SIMV_VC', ''],
  ['SIMV_PC', ''],
  ['APRV', ''],
  ['NPPV', 'ST'],
  ['NPPV', 'S'],
  ['NPPV', 'CPAP']
]

describe('設定のグループ', () => {
  it('コアのどの項目にもグループが決まっている(表に無い項目が other に紛れない)', () => {
    const fields = new Set(spec.modes.flatMap(m => m.fields.map(f => f.field)))
    const main = ['vt_ml', 'pinsp_ccm', 'ps_ccm', 'rate_bpm', 'peep_ccm', 'fio2_pct', 'ipap_ccm']
    for (const field of main) expect(settingGroupOf(field)).toBe('main')
    const other = [...fields].filter(f => settingGroupOf(f) === 'other')
    expect(other.sort()).toEqual(['apnea_ms', 'mask_type'])
  })

  it('グループの中の並びは元の並びのまま・空のグループは出さない', () => {
    const fields = _fields('APRV')
    const groups = groupSettings(fields, f => f)
    expect(groups.map(g => g.id)).toEqual(['main', 'timing'])
    expect(groups.flatMap(g => g.items).sort()).toEqual([...fields].sort())
  })

  for (const kind of ['wide', 'compact'] as const) {
    it(`${kind}: どのモードでも、タイルは区画に収まり、重ならず、主な設定は大きい`, () => {
      const box = ventLayout(kind, true).panelBoxes.tiles
      const maxColumns = ventLayout(kind, true).panelBoxes.maxColumns
      for (const [mode, nppvType] of _CASES) {
        const fields = _fields(mode, nppvType || 'ST')
        const groups = groupSettings(
          fields.map((field, index) => ({ field, index })),
          e => e.field
        )
        const layout = layoutSettings(groups, box, {
          mainColumns: kind === 'wide' ? 7 : 3,
          smallColumns: maxColumns,
          smallHeight: MIN_TOUCH[kind],
          header: 22
        })
        expect(layout.tiles.map(t => t.index)).toEqual(fields.map((_, i) => i))
        for (const t of layout.tiles) {
          expect(t.x).toBeGreaterThanOrEqual(box.x - 0.01)
          expect(t.y).toBeGreaterThanOrEqual(box.y - 0.01)
          expect(t.x + t.width).toBeLessThanOrEqual(box.x + box.width + 0.01)
          expect(t.y + t.height).toBeLessThanOrEqual(box.y + box.height + 0.01)
          // 押せる大きさ(CSS で縮むので、キャンバスの px で 56 以上)
          expect(t.height, `${mode} ${fields[t.index]}`).toBeGreaterThanOrEqual(56)
          // スマホは指で押す的の大きさ(MIN_TOUCH)を保つ
          if (kind === 'compact') expect(t.height).toBeGreaterThanOrEqual(MIN_TOUCH.compact - 0.01)
        }
        for (const a of layout.tiles) {
          for (const b of layout.tiles) {
            if (a === b) continue
            const apart =
              a.x + a.width <= b.x + 0.01 ||
              b.x + b.width <= a.x + 0.01 ||
              a.y + a.height <= b.y + 0.01 ||
              b.y + b.height <= a.y + 0.01
            expect(apart).toBe(true)
          }
        }
        const large = layout.tiles.filter(t => t.large)
        const small = layout.tiles.filter(t => !t.large)
        expect(large.map(t => fields[t.index])).toContain('mode')
        if (small.length > 0) expect(large[0]!.height).toBeGreaterThan(small[0]!.height)
      }
    })
  }
})
