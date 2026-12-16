import { Group, Mesh, TubeGeometry, Vector3, type Object3D } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadVentilatorCore, scenarioJson } from '@/sim/ventilator/__tests__/coreFixture'
import { VentilatorEngine } from '@/sim/ventilator/engine'
import {
  headwallOrigin,
  rackOutletX,
  ventOutletX,
  ventPlug
} from '@/sim/ventilator/bedside/bedsidePower'
import { cvDressing } from '@/sim/ventilator/bedside/cvDressing'
import { buildDevice } from '@/sim/ventilator/bedside/deviceModel'
import { station } from '@/sim/ventilator/bedside/equipment'
import { patientLine } from '@/sim/ventilator/bedside/infusionLines'
import { infusionStand } from '@/sim/ventilator/bedside/infusionStand'
import { Kit } from '@/sim/ventilator/bedside/kit'

beforeAll(() => loadVentilatorCore())

function _part(parent: Object3D, name: string) {
  const parts = parent.getObjectsByProperty('name', name)
  expect(parts).toHaveLength(1)
  const [part] = parts
  if (!part) throw new Error(name)
  return part
}

function _point(line: Object3D, t: number) {
  if (!(line instanceof Mesh && line.geometry instanceof TubeGeometry)) throw new Error(line.name)
  return line.localToWorld(line.geometry.parameters.path.getPoint(t))
}

function _near(a: Vector3, b: Vector3) {
  expect(a.distanceTo(b)).toBeLessThan(0.0001)
}

describe.each([true, false])('ベッドサイドの配線 (lite=%s)', lite => {
  it('4 台を 1 本で給電し、各出口から集合部を経て首元まで切れ目がない', () => {
    const room = new Group()
    const kit = new Kit(lite)
    const outlet = infusionStand(kit, room)
    const power = _part(room, 'rack-power')
    const plug = _part(room, 'rack-plug')
    expect(plug.position.x).toBe(rackOutletX)
    _near(_point(power, 0), _part(room, 'power-inlet').localToWorld(new Vector3(0, 0, -0.059)))
    _near(_point(power, 1), plug.localToWorld(new Vector3(0, -0.04, 0.033)))
    expect(room.getObjectsByProperty('name', 'rack-contact')).toHaveLength(4)
    const lines = room.getObjectsByProperty('name', 'pump-line')
    const inlets = room.getObjectsByProperty('name', 'infusion-inlet')
    expect(lines).toHaveLength(4)
    expect(inlets).toHaveLength(4)
    // 集合部の左からシリンジ上段・下段、輸液下段(左バッグ)・上段(右バッグ)の順。
    const pumps = [
      ...room
        .getObjectsByProperty('name', 'syringe-pump')
        .sort((a, b) => b.position.y - a.position.y),
      ...room
        .getObjectsByProperty('name', 'infusion-pump')
        .sort((a, b) => a.position.y - b.position.y)
    ]
    for (const [i, line] of lines.entries()) {
      const pump = pumps[i]
      const port = inlets[i]
      if (!pump || !port) throw new Error(line.name)
      const point =
        i < 2
          ? new Vector3(-0.105, -0.02, 0.087)
          : new Vector3(i === 2 ? -0.094 : 0.094, -0.064, 0.096)
      _near(_point(line, 0), pump.localToWorld(point))
      _near(_point(line, 1), port.localToWorld(new Vector3(0, -0.024, 0)))
    }
    const back = station(room, [0, 0.62, 0.08])
    back.rotation.x = 0.44
    const head = station(back, [0, 0.137, -0.711])
    head.rotation.x = 0.18
    patientLine(kit, back, outlet)
    const extension = _part(back, 'cv-extension')
    _near(_point(extension, 0), new Vector3(...outlet))
    const move = cvDressing(kit, back, head, lite ? 'female' : 'male')
    const catheter = _part(head, 'cv-catheter')
    const tube = _part(back, 'cv-tail')
    for (const angle of [0, -0.24, 0.24]) {
      head.rotation.z = angle
      move()
      // 背もたれの座標で -Z が頭側。先端だけでなく刺入部を出た直後の向きも確かめる。
      const insertion = back.worldToLocal(_point(catheter, 0))
      const first = back.worldToLocal(_point(catheter, 0.1))
      expect(first.z).toBeLessThan(insertion.z)
      expect(back.worldToLocal(_point(catheter, 1)).z).toBeLessThan(insertion.z)
      _near(_point(catheter, 1), tube.localToWorld(new Vector3(0, 0.5, 0)))
      _near(tube.localToWorld(new Vector3(0, -0.5, 0)), _point(extension, 1))
      _near(
        tube.localToWorld(new Vector3(0, 0.5, 0)),
        _part(head, 'cv-hub').getWorldPosition(new Vector3())
      )
    }
    kit.dispose()
  })

  it.each([false, true])('呼吸器の背面から壁の差込口まで電源を接続する (NPPV=%s)', mask => {
    const kit = new Kit(lite)
    const room = new Group()
    buildDevice(kit, room, mask, true)
    ventPlug(kit, room)(null)
    const cord = _part(room, 'vent-power')
    _near(_point(cord, 0), _part(room, 'power-inlet').localToWorld(new Vector3(0, 0, -0.059)))
    const wall = _point(cord, 1)
    expect(wall.x).toBeCloseTo(ventOutletX, 6)
    const tail = _part(room, 'vent-power-tail')
    expect(tail.position.x).toBeCloseTo(wall.x, 6)
    expect(tail.position.z).toBeCloseTo(wall.z, 6)
    expect(tail.position.y - tail.scale.y / 2).toBeCloseTo(wall.y, 2)
    expect(_part(room, 'vent-plug').position.z).toBeCloseTo(headwallOrigin[2] + 0.072)
    kit.dispose()
  })
})

it('停電は点検前に明かさず、一般電源と分かった後も直すまではプラグを動かさない', () => {
  const kit = new Kit()
  const scene = new Group()
  const sync = ventPlug(kit, scene)
  const sim = new VentilatorEngine(scenarioJson('vt-029'), '1')
  try {
    const plug = _part(scene, 'vent-plug')
    const mark = _part(scene, 'vent-outlet-mark')
    sync(sim.view())
    const start = plug.position.clone()
    sim.step(40000)
    expect(sim.view().power).toBe('battery')
    sync(sim.view())
    expect(mark.position.y).toBe(start.y)
    sim.apply({ type: 'inspect', site: 'gas_supply' })
    sim.step(30000)
    sync(sim.view())
    expect(mark.position.y).not.toBe(start.y)
    expect(plug.position).toEqual(start)
    sim.apply({ type: 'fix', site: 'gas_supply' })
    sim.step(30000)
    expect(sim.view().power).toBe('ac')
    sync(sim.view())
    expect(plug.position.y).toBe(mark.position.y)
    expect(plug.position.y).not.toBe(start.y)
  } finally {
    sim.free()
    kit.dispose()
  }
})
