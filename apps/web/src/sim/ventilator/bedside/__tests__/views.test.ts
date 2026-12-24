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

  it.each([
    [382, 392, 'device'],
    [614, 468, 'device'],
    [1440, 691, 'room']
  ] as const)('画角にポンプの右端と口元を収める %d x %d %s', (width, height, view) => {
    const { rig } = _room()
    rig.resize(width, height)
    rig.move(view, false)
    for (const point of [
      new Vector3(1.537, 1.47, -0.28),
      new Vector3(1.537, 0.99, -0.28),
      new Vector3(0, 1.15, -0.5)
    ]) {
      point.project(rig.camera)
      expect(Math.abs(point.x)).toBeLessThan(1)
      expect(Math.abs(point.y)).toBeLessThan(1)
    }
  })

  it('スマホの縦長の病室は寄る(口元とベッドは収め、電子カルテ・呼吸器の端は欠けてよい)', () => {
    const { rig } = _room()
    rig.resize(382, 676)
    rig.move('room', false)
    for (const point of [new Vector3(0, 1.15, -0.5), new Vector3(0, 0.6, 1.0)]) {
      point.project(rig.camera)
      expect(Math.abs(point.x)).toBeLessThan(1)
      expect(Math.abs(point.y)).toBeLessThan(1)
    }
    // 前の画角(幅 3.225 m を収める)は注視点から約 8.3 m
    expect(rig.camera.position.distanceTo(new Vector3(0.063, 0.98, -0.19))).toBeLessThan(6)
  })

  it('全面に描きつつ、パネルを除いた領域の中央と機器のタップ位置をそろえる', () => {
    const { rig, exam } = _room()
    rig.move('exam', true)
    rig.update(10)
    const frame = { x: 12, y: 76, width: 800, height: 560 }
    rig.resize(1280, 750, frame)
    rig.update(11)
    const center = new Vector2(
      (frame.x + frame.width / 2) / 640 - 1,
      1 - (frame.y + frame.height / 2) / 375
    )
    const p = exam.panel.position.clone().project(rig.camera)
    expect(p.x).toBeCloseTo(center.x)
    expect(p.y).toBeCloseTo(center.y)
    expect(rig.target(center, { exam: exam.panel })).toBe('exam')
    expect(rig.pickSite([['y_piece', exam.panel]], center, 1280, 750)).toBe('y_piece')
    rig.resize(390, 610)
    const restored = exam.panel.position.clone().project(rig.camera)
    expect(restored.x).toBeCloseTo(0)
    expect(restored.y).toBeCloseTo(0)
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
