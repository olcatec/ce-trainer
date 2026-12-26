import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { readFileSync } from 'node:fs'
import { BoxGeometry, BufferAttribute, Mesh, MeshBasicMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { makeView } from '@/sim/cleaning/view'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { readAgents } from '@/sim/cleaning/readAgents'
import { isolateHousing } from '@/sim/cleaning/housing'

initSync({
  module: new Uint8Array(
    readFileSync(new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url))
  )
})
const _rules = readAgents()
describe('機器単位の布幅', () => {
  it('全機種で表裏・縁・曲面・細部に移っても同じ幅を使う', () => {
    const dirt = new Dirt()
    for (const device of SURFACE_DEVICES) {
      const b = new Board(device, dirt, 1, false, _rules)
      const span = Math.max(...b.panels.map(p => Math.max(p.width, p.height)))
      for (const level of [0, 2, 5, 6, 12]) {
        const widths = new Set<number>()
        for (const [i, p] of b.panels.entries()) {
          b.focus(i)
          for (const x of [p.x, p.x + p.width * 0.49]) {
            const stroke = b.wipe(x, p.y, level, -1, false)!
            widths.add(stroke.radius)
            b.lift()
          }
        }
        expect(widths.size, device).toBe(1)
        if (!level) {
          const [r] = widths
          expect(r!).toBeGreaterThanOrEqual(span * 0.065 - 0.001)
          expect(r!).toBeLessThanOrEqual(span * 0.11 + 0.001)
        }
      }
      b.dispose()
    }
    dirt.dispose()
  })
  it('支柱の拭き残しに自動で寄っても特大クロスは画面の短辺の半分に収まる', () => {
    const view = makeView({ clientWidth: 370, clientHeight: 440 } as HTMLCanvasElement)
    const dirt = new Dirt()
    const b = new Board('patient-monitor', dirt, 1, false, _rules, true)
    b.focus(b.panels.findIndex(p => p.postRadius))
    view.hint(b, 12)
    const width = 2 * b.wipe(b.panel.x, b.panel.y, 12, -1, false)!.radius
    expect(width).toBeLessThanOrEqual(Math.min(view.camera.right, view.camera.top) + 0.001)
    b.dispose()
    dirt.dispose()
  })
  it('手動指定とワイドボーナスは布幅と実際の拭き取り範囲に反映する', () => {
    const dirt = new Dirt()
    const wipe = (tool: number, boosted: boolean) => {
      const b = new Board('patient-monitor', dirt, 1, false, _rules, boosted)
      const result = b.wipe(0, 82, 12, tool, false)!
      b.dispose()
      return result
    }
    const a = wipe(0, false),
      b = wipe(0, true),
      c = wipe(1, false)
    expect(a.radius).toBe(20)
    expect(b.radius).toBe(28)
    expect(c.radius).toBe(32)
    expect(a.worked).toBeLessThan(b.worked)
    expect(b.worked).toBeLessThan(c.worked)
    dirt.dispose()
  })
})
describe('外装を残して付属品を外す', () => {
  it('面ごとに頂点が分かれていても輸液ポンプの右壁と底を残し、同じ材質の下段は外す', () => {
    const geo = new BoxGeometry(0.0684, 0.114, 0.072).translate(0, 0.344, 0.058)
    const index = geo.index!
    const vertices = geo.getAttribute('position')
    // 同じ材質の別部品を合成する。
    const lower = vertices.clone()
    for (let i = 0; i < lower.count; i++) lower.setY(i, lower.getY(i) - 0.2)
    const coords = new Float32Array([...vertices.array, ...lower.array])
    const ids = Array.from(index.array)
    geo.setAttribute('position', new BufferAttribute(coords, 3))
    geo.setIndex([...ids, ...ids.map(i => i + vertices.count)])
    const mesh = new Mesh(geo, new MeshBasicMaterial())
    isolateHousing(mesh, 'infusion-pump')
    expect(Array.from(geo.index!.array)).toEqual(ids)
    expect(mesh.visible).toBe(true)
    geo.dispose()
    mesh.material.dispose()
  })
})
