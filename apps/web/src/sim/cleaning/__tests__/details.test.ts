import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { readFileSync } from 'node:fs'
import { Ray, Raycaster, Vector2, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { direction } from '@/sim/cleaning/guidance'
import { contact } from '@/sim/cleaning/contact'
import { VIEWS } from '@/sim/cleaning/exterior'
import { ORIGINALS, FOLDED } from '@/sim/cleaning/devices'
import { Dirt } from '@/sim/cleaning/dirt'
import { panelMask, panelPoint } from '@/sim/cleaning/faces'
import { pattern } from '@/sim/cleaning/pattern'
import { soilFor } from '@/sim/cleaning/soil'
import { readAgents } from '@/sim/cleaning/readAgents'
import { makeView } from '@/sim/cleaning/view'

initSync({
  module: new Uint8Array(
    readFileSync(new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url))
  )
})
const _rules = readAgents()

describe('細部の清拭', () => {
  it.each(ORIGINALS)('%sでつまみやボタンの縁に汚れと重点箇所が一致する', id => {
    const panels = VIEWS[id].panels
    const index = panels.findIndex(p => p.controls)
    const p = panels[index]!
    const soil = soilFor(_rules, id, p, 4, index)
    const { cells, width, height, fine } = panelMask(p)
    const { layers, detail } = pattern(cells, width, height, soil, 4, fine)
    expect(fine.includes(2)).toBe(true)
    for (let i = 0; i < cells.length; i++)
      if (fine[i] === 2) {
        expect(cells[i]).toBe(2)
        expect(layers[i]).toBe(soil.layers)
        expect(detail[i]).toBeGreaterThan(0)
      }
    for (const [x, y, , h] of p.controls!) {
      const dir = new Vector3(0.35, 0, -1).normalize()
      const v = new Vector3(x, y, p.z + h).addScaledVector(dir, -500)
      const hit = contact(new Ray(v, dir), panels)
      expect(hit?.index).toBe(index)
      expect(hit?.x).toBeCloseTo(x)
    }
  })
  it('おまかせで細部用に切り替え、手動の指定を保つ', () => {
    const dirt = new Dirt()
    const b = new Board('patient-monitor', dirt, 1, false, _rules)
    expect(b.wipe(0, 82, 0, -1, false)?.tool).toBe(0)
    expect(b.wipe(80, 26, 0, -1, false)?.tool).toBe(FOLDED)
    expect(b.wipe(80, 26, 5, -1, false)?.tool).toBe(2)
    expect(b.wipe(80, 26, 5, 1, false)?.tool).toBe(1)
    expect(b.wipe(0, 82, 5, -1, false)?.tool).toBe(1)
    b.dispose()
    dirt.dispose()
  })
  it('真横から届かない支柱は正面に回すよう案内する', () => {
    const panel = VIEWS['patient-monitor'].panels.find(p => p.postRadius)!
    const mark = { panel, x: panel.x + panel.width * 0.38, y: panel.y }
    expect(direction(mark, -Math.PI / 2, 0)).toBe('right')
    expect(direction(mark, 0, 0)).toBe('target')
  })
  it('固定部は除外し、くぼみの縁にだけ重点箇所を追加する', () => {
    const p = VIEWS['infusion-pump'].panels[2]!
    const { cells, width, height, fine } = panelMask(p)
    const center = Math.floor(height / 2) * width + Math.floor(width / 2)
    expect(cells[center]).toBe(0)
    expect(fine[center]).toBe(0)
    expect(fine.some((f, i) => f === 2 && cells[i + width] === 0)).toBe(true)
  })
  it.each(['patient-monitor', 'pulse-oximeter', 'defibrillator'] as const)(
    '%sの支柱は左右と裏表を分け、曲面の座標を往復できる',
    id => {
      const panels = VIEWS[id].panels
      const posts = panels.filter(p => p.postRadius)
      expect(posts).toHaveLength(id === 'defibrillator' ? 2 : 4)
      for (const p of posts)
        for (const x of [p.x - p.width * 0.38, p.x, p.x + p.width * 0.38]) {
          const point = new Vector3(...panelPoint(p, x, p.y))
          const dir = new Vector3(0, 0, p.face === 'front' ? -1 : 1)
          const hit = contact(new Ray(point.addScaledVector(dir, -500), dir), panels)
          expect(hit?.index).toBe(panels.indexOf(p))
          expect(hit?.x).toBeCloseTo(x)
          expect(
            contact(new Ray(point.addScaledVector(dir, 1000), dir.negate()), [p])
          ).toBeUndefined()
        }
    }
  )
  it.each(SURFACE_DEVICES)('%sで虫眼鏡の中心を拭いて全区画に届く', id => {
    const view = makeView({ clientWidth: 370, clientHeight: 440 } as HTMLCanvasElement)
    const dirt = new Dirt()
    const b = new Board(id, dirt, 4, false, _rules)
    const ray = new Raycaster()
    for (let step = 0; step < 1600 && b.metrics.remaining; step++) {
      b.next()
      view.hint(b)
      view.local.updateWorldMatrix(true, false)
      ray.setFromCamera(new Vector2(), view.camera)
      const hit = contact(ray.ray.applyMatrix4(view.local.matrixWorld.clone().invert()), b.panels)
      const msg = [b.panel.label, b.index, b.target(), hit?.index].join(' ')
      expect(hit?.index, msg).toBe(b.index)
      expect(b.wipe(hit!.x, hit!.y, 0, -1, false)?.worked, msg).toBeGreaterThan(0)
      b.lift()
    }
    expect(b.metrics.remaining).toBe(0)
    b.dispose()
    dirt.dispose()
  })
})
