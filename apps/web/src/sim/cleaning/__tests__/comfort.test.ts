import { describe, expect, it } from 'vitest'
import { Orbit, pairOf } from '@/sim/cleaning/orbit'
import { makeView } from '@/sim/cleaning/view'
import { direction } from '@/sim/cleaning/guidance'
import { VIEWS } from '@/sim/cleaning/exterior'
import { narrowEdge } from '@/sim/cleaning/faces'
import { PixelBudget } from '@/sim/cleaning/quality'

const _origin = { x: 100, y: 100, distance: 80 }
const _panel = VIEWS['patient-monitor'].panels
describe('回転と拡大', () => {
  it('ショートカットは拡大と移動を解除し、指定した面を正対させる', () => {
    const view = makeView({ clientWidth: 390, clientHeight: 844 } as HTMLCanvasElement)
    const board = { device: 'patient-monitor' } as const
    view.reset(board)
    const size = view.camera.top
    for (const face of ['left', 'back', 'right', 'top', 'front'] as const) {
      view.move(83, 28, 2, { x: 0.1, y: 0.2 })
      view.reset(board, face)
      expect(view.face).toBe(face)
      expect(view.camera.position.toArray()).toEqual([0, 0, 3500])
      expect(view.camera.top).toBe(size)
      expect(view.pivot.rotation.x).toBe(face === 'top' ? Math.PI / 2 : 0)
    }
  })
  it('2本指の平行移動ではわずかな指間距離の変化を無視し、連続した操作だけに慣性を付ける', () => {
    const gesture = new Orbit(_origin, 0)
    expect(gesture.update({ ..._origin, x: 101 }, 1)).toBeUndefined()
    expect(gesture.update({ ..._origin, x: 118, distance: 82 }, 16)).toMatchObject({
      dx: 18,
      dy: 0,
      scale: 1
    })
    expect(gesture.tail(17)).toBeUndefined()
    gesture.update({ ..._origin, x: 142, distance: 81 }, 32)
    expect(gesture.tail(40)).toEqual({ x: 18, y: 0 })
    expect(gesture.tail(120)).toBeUndefined()
  })
  it('ピンチから同時操作、回転、縮小へと指を離さず移れる', () => {
    const gesture = new Orbit(_origin, 0)
    expect(gesture.update({ x: 101, y: 100, distance: 100 }, 15)).toMatchObject({
      dx: 0,
      dy: 0,
      scale: 1.25
    })
    expect(gesture.update({ x: 115, y: 110, distance: 150 }, 30)).toMatchObject({
      scale: 1.5,
      dx: 15,
      dy: 10
    })
    expect(gesture.tail(31)).toBeUndefined()
    expect(gesture.update({ x: 140, y: 110, distance: 150 }, 45)).toMatchObject({
      scale: 1,
      dx: 25,
      dy: 0
    })
    expect(gesture.update({ x: 140, y: 110, distance: 75 }, 60)).toMatchObject({
      dx: 0,
      dy: 0,
      scale: 0.5
    })
    expect(gesture.tail(65)).toBeUndefined()
  })
  it('少しずつ指を広げながら回しても距離の変化を取りこぼさない', () => {
    const gesture = new Orbit(_origin, 0)
    let scale = 1,
      angle = 0
    for (let i = 1; i <= 30; i++) {
      const delta = gesture.update({ x: 100 + i * 3, y: 100, distance: 80 + i }, i * 16)!
      scale *= delta.scale
      angle += delta.dx
    }
    expect(scale).toBeCloseTo(110 / 80)
    expect(angle).toBe(90)
    const point = { clientX: 20, clientY: 20 }
    expect(pairOf(point, point).distance).toBe(16)
  })
  it('中点と間隔の同時変化でカメラの倍率と機器の角度を一度に変える', () => {
    const view = makeView({ clientWidth: 400, clientHeight: 400 } as HTMLCanvasElement)
    view.reset({ device: 'patient-monitor' }, 'front')
    const before = view.camera.top
    const gesture = new Orbit(_origin, 0)
    const delta = gesture.update({ x: 250, y: 130, distance: 120 }, 16)!
    view.move(delta.dx, delta.dy, delta.scale)
    expect(view.face).toBe('left')
    expect(view.pivot.rotation.x).toBeGreaterThan(0)
    expect(view.camera.top).toBeCloseTo(before / 1.5)
  })
  it('左右の端でピンチと回転を繰り返してもカメラは中央に固定される', () => {
    const view = makeView({ clientWidth: 400, clientHeight: 400 } as HTMLCanvasElement)
    view.reset({ device: 'patient-monitor' })
    const size = view.camera.top
    const gesture = new Orbit({ x: 330, y: 70, distance: 60 }, 0)
    for (const [i, pair] of [
      { x: 330, y: 70, distance: 90 },
      { x: 50, y: 250, distance: 110 },
      { x: 50, y: 250, distance: 60 }
    ].entries()) {
      const { dx, dy, scale } = gesture.update(pair, (i + 1) * 16)!
      expect(view.move(dx, dy, scale)).toBe(true)
      expect(view.camera.position.toArray()).toEqual([0, 0, 3500])
      expect(view.camera.top).toBeCloseTo((size * 60) / pair.distance)
    }
    view.move(0, 0, 20)
    expect(view.move(0, 0, 1.5)).toBe(false)
  })
  it('PCのホイールはカーソル位置を保ち、縮小すると全体に戻る', () => {
    const view = makeView({ clientWidth: 400, clientHeight: 400 } as HTMLCanvasElement)
    view.reset({ device: 'patient-monitor' })
    const { camera, pivot } = view
    const before = pivot.rotation.clone()
    const x = 0.32 * camera.right,
      y = -0.4 * camera.top
    view.move(0, 0, 2, { x: 0.32, y: -0.4 })
    expect((x - camera.position.x) / camera.right).toBeCloseTo(0.32)
    expect((y - camera.position.y) / camera.top).toBeCloseTo(-0.4)
    expect(pivot.rotation.equals(before)).toBe(true)
    view.move(0, 0, 0.505, { x: 0, y: 0 })
    expect(Math.abs(camera.position.x)).toBeLessThan(camera.right * 0.011)
    view.move(0, 0, 0.9, { x: 0, y: 0 })
    expect(camera.position.x).toBe(0)
    expect(camera.position.y).toBe(0)
  })
})
describe('仕上げアシスト', () => {
  it('最短の向き、上面、取っ手の裏と正面の案内を区別する', () => {
    const aim = (i: number, yaw: number, pitch: number) => {
      const panel = _panel[i]!
      return direction({ panel, x: panel.x, y: panel.y }, yaw, pitch)
    }
    expect(aim(0, 0, 0)).toBe('target')
    expect(aim(1, 0, 0)).toBe('left')
    expect(aim(3, Math.PI * 2, 0)).toBe('right')
    expect(aim(4, 0, 0)).toBe('down')
    const back = _panel.findIndex(p => p.underside === 'back')
    expect(aim(back, Math.PI, Math.PI / 2)).toBe('up')
    expect(aim(back, Math.PI, -0.09)).toBe('target')
    expect(aim(back, Math.PI - 1.15, 0)).toBe('right')
    expect(aim(back, Math.PI + 1.15, 0)).toBe('left')
    expect(aim(back, Math.PI, -0.15)).toBe('down')
  })
  it('細い外装の補正は長辺の4分の1以下だけに付く', () => {
    expect(narrowEdge({ ..._panel[0]!, width: 100, height: 25 })).toBe(2)
    expect(narrowEdge({ ..._panel[0]!, width: 26, height: 100 })).toBe(0)
  })
})
describe('描画負荷', () => {
  it('休止を遅いフレームと数えず、負荷に合わせて段階的に解像度を戻す', () => {
    const budget = new PixelBudget()
    const ratio = () => budget.ratio(400, 500, 3)
    let ms = 1
    for (let i = 0; i < 10; i++) {
      budget.pause()
      budget.sample((ms += 100))
    }
    expect(ratio()).toBe(2)
    for (let i = 0; i < 8; i++) budget.sample((ms += 40))
    expect(ratio()).toBe(1.5)
    for (let i = 0; i < 100; i++) budget.sample((ms += 16))
    expect(ratio()).toBe(2)
    expect(budget.ratio(2000, 2000, 2)).toBeLessThan(1)
  })
})
