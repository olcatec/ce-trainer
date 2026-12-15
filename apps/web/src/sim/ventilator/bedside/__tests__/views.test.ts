import { describe, expect, it } from 'vitest'
import { Mesh, PlaneGeometry, Vector2, Vector3 } from 'three'
import { BedsideCamera } from '@/sim/ventilator/bedside/views'

function _display(x: number) {
  const panel = new Mesh(new PlaneGeometry())
  panel.position.set(x, 1.3, -0.35)
  panel.scale.set(0.5, 0.28, 1)
  panel.rotation.y = -x * 0.38
  return { panel }
}

function _room() {
  const monitor = _display(-0.61)
  const control = _display(0.89)
  const exam = _display(-1)
  const rig = new BedsideCamera({ monitor, control, exam })
  rig.resize(1240, 722)
  return { rig, monitor, control, exam }
}

describe('ベッドサイドのカメラ', () => {
  it.each([
    [1240, 722],
    [382, 489],
    [690, 324]
  ])('画面をタップして正面で液晶の四隅を収める %d x %d', (w, h) => {
    const { rig, control, monitor } = _room()
    rig.resize(w, h)
    const panel = control.panel
    const p = panel.position.clone().project(rig.camera)
    expect(rig.target(new Vector2(p.x, p.y), { monitor: monitor.panel, control: panel })).toBe(
      'control'
    )
    const start = rig.camera.position.distanceTo(panel.position)
    rig.move('control', true)
    rig.update(10)
    rig.update(10.4)
    expect(rig.progress).toBeGreaterThan(0)
    expect(rig.camera.position.distanceTo(panel.position)).toBeLessThan(start)
    rig.update(11)
    expect(rig.progress).toBe(1)
    for (const x of [-0.5, 0.5]) {
      for (const y of [-0.5, 0.5]) {
        const pixel = panel.localToWorld(new Vector3(x, y, 0)).project(rig.camera)
        expect(Math.abs(pixel.x)).toBeLessThan(0.95)
        expect(Math.abs(pixel.y)).toBeLessThan(0.91)
      }
    }
  })

  it('機器間の移動中に行き先を選び直しても位置は飛ばず、幅変更後の電子カルテを中央に置く', () => {
    const { rig, exam } = _room()
    rig.move('monitor', false)
    rig.move('control', true)
    rig.update(0)
    rig.update(0.33)
    const previous = rig.camera.position.clone()
    rig.move('exam', true)
    rig.update(0.34)
    expect(rig.camera.position.distanceTo(previous)).toBeCloseTo(0)
    rig.resize(380, 490)
    rig.update(1.3)
    const center = exam.panel.position.clone().project(rig.camera)
    expect(center.x).toBeCloseTo(0)
    expect(center.y).toBeCloseTo(0)
    expect(rig.view).toBe('exam')
    rig.move('room', false)
    expect(rig.progress).toBe(1)
  })
})
