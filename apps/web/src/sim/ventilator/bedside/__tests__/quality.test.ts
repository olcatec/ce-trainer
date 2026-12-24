import { Group, Mesh, Scene } from 'three'
import { describe, it, expect } from 'vitest'
import { buildBedsideRoom } from '@/sim/ventilator/bedside/bedsideRoom'
import { buildDevice } from '@/sim/ventilator/bedside/deviceModel'
import { buildBed } from '@/sim/ventilator/bedside/hospitalBed'
import { Kit } from '@/sim/ventilator/bedside/kit'
import { infusionStand } from '@/sim/ventilator/bedside/infusionStand'
import { buildHose } from '@/sim/ventilator/bedside/corrugatedHose'
import { lightweight, roomRatio } from '@/sim/ventilator/bedside/quality'

function _room(lite: boolean) {
  const scene = new Scene()
  const kit = new Kit(lite)
  const { key } = buildBedsideRoom(kit, scene)
  const bed = new Group()
  scene.add(bed)
  buildBed(kit, bed)
  const device = buildDevice(kit, scene, false, true)
  buildHose(
    kit,
    scene,
    [
      [0, 1, 0],
      [0.3, 1, 0.3],
      [0.3, 0.5, 0.7]
    ],
    0.012,
    { color: 0xabcdef }
  )
  let triangles = 0
  scene.traverse(node => {
    if (node instanceof Mesh) {
      const g = node.geometry
      triangles += (g.index?.count ?? g.getAttribute('position').count) / 3
    }
  })
  kit.dispose()
  key.shadow.dispose()
  return { device, triangles, shadow: key.shadow.mapSize.x }
}

describe('ベッドサイドの描画品質', () => {
  it('スマホは向きを変えても軽量版を維持し、PC の解像度は窓の幅で下げない', () => {
    expect(lightweight(390, 844, true)).toBe(true)
    expect(lightweight(844, 390, true)).toBe(true)
    expect(lightweight(1920, 1080, false)).toBe(false)
    expect(lightweight(1366, 768, false)).toBe(false)
    expect(roomRatio(false, 2.5, false, 1920, 8192)).toBe(2.5)
    expect(roomRatio(false, 2.5, true, 1920, 8192)).toBe(2.5)
    expect(roomRatio(false, 3, false, 4096, 8192)).toBe(2)
    expect(roomRatio(true, 3, false, 844, 4096)).toBe(1.5)
    expect(roomRatio(true, 3, true, 844, 4096)).toBeLessThan(1.5)
  })
  it.each([true, false])(
    '点滴台は上段に輸液ポンプ、下段にシリンジポンプを固定する (lite=%s)',
    lite => {
      const kit = new Kit(lite)
      const stand = new Group()
      infusionStand(kit, stand)
      const heights = (name: string) =>
        stand.getObjectsByProperty('name', name).map(item => item.position.y)
      const upper = heights('infusion-pump')
      const lower = heights('syringe-pump')
      expect(upper).toHaveLength(2)
      expect(lower).toHaveLength(2)
      expect(Math.min(...upper) - 0.117 / 2).toBeGreaterThan(Math.max(...lower) + 0.092 / 2)
      kit.dispose()
    }
  )

  it('軽量化しても接続口と点検位置は変えない', () => {
    const lite = _room(true)
    const full = _room(false)
    expect(lite.device).toEqual(full.device)
    expect(lite.triangles).toBeLessThan(0.6 * full.triangles)
    expect(lite.shadow).toBeLessThan(full.shadow)
  })
})
