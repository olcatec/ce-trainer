import { describe, expect, it } from 'vitest'
import { Ray, Vector3 } from 'three'
import { contact } from '@/sim/cleaning/contact'
import { strokePoints } from '@/sim/cleaning/gestures'
import { VIEWS } from '@/sim/cleaning/exterior'
import { ORIGINALS } from '@/sim/cleaning/devices'
import { panelPoint, NORMALS } from '@/sim/cleaning/faces'

const _canvas = { left: 100, top: 20, width: 300, height: 200 } as DOMRect
function _event(x: number, y: number, samples: PointerEvent[] = []) {
  return {
    clientX: x,
    clientY: y,
    type: 'pointermove',
    getCoalescedEvents: () => samples
  } as PointerEvent
}

describe('なぞり清拭', () => {
  it('合成されたサンプルに含まれない最新の座標までなぞる', () => {
    const path = strokePoints(_canvas, _event(100, 120), _event(400, 120, [_event(250, 20)]), true)
    expect(path[0]).toEqual({ x: -1, y: 0 })
    expect(path).toContainEqual({ x: 0, y: 1 })
    expect(path.at(-1)).toEqual({ x: 1, y: 0 })
    expect(path.length).toBeGreaterThan(100)
  })
  it('同じ点のタップと指を離したときの重複を区別する', () => {
    const event = _event(250, 120)
    expect(strokePoints(_canvas, event, event, true)).toEqual([{ x: 0, y: 0 }])
    expect(strokePoints(_canvas, event, event, false)).toEqual([])
  })
  it.each(ORIGINALS)('%sの各区画を任意の順で直接拭ける', device => {
    const panels = VIEWS[device].panels
    for (const [index, panel] of panels.entries()) {
      const [nx, nz] = NORMALS[panel.face]
      // グリップ下部は真下の本体を通らず、手前または奥から拭く。
      if (panel.underside) {
        const sign = panel.underside === 'front' ? 1 : -1
        const point = new Vector3(...panelPoint(panel, panel.x, panel.y))
        point.z += 500 * sign
        const hit = contact(new Ray(point, new Vector3(0, 0, -sign)), panels)
        expect(hit?.index).toBe(index)
        expect(hit?.y).toBeCloseTo(panel.y)
        continue
      }
      const origin = new Vector3(...panelPoint(panel, panel.x, panel.y, 500))
      const direction =
        panel.face === 'top'
          ? new Vector3(...panelPoint(panel, panel.x, panel.y)).sub(origin).normalize()
          : new Vector3(-nx, 0, -nz)
      const hit = contact(new Ray(origin, direction), panels)
      expect(hit?.index).toBe(index)
      expect(hit?.x).toBeCloseTo(panel.x)
      expect(hit?.y).toBeCloseTo(panel.y)
    }
  })
  it('取っ手の手前と奥を展開した格子に写し、裏を通り抜けない', () => {
    const panels = VIEWS['patient-monitor'].panels
    const grip = panels.find(p => p.radius)!
    for (const offset of [-9, -4, 0, 4, 9]) {
      const y = grip.y + offset
      const top = new Vector3(...panelPoint(grip, 0, y))
      top.y += 500
      const hit = contact(new Ray(top, new Vector3(0, -1, 0)), panels)
      expect(hit?.index).toBe(panels.indexOf(grip))
      expect(hit?.y).toBeCloseTo(y)
    }
  })
  it('同じ斜めの視点で正面と右側面に触れ、背面には抜けない', () => {
    const panels = VIEWS['patient-monitor'].panels
    const direction = new Vector3(-1, 0, -1).normalize()
    const hit = (x: number, z: number) => contact(new Ray(new Vector3(x, 82, z), direction), panels)
    expect(hit(500, 556)?.index).toBe(0)
    expect(hit(599, 538)?.index).toBe(1)
    expect(hit(900, 200)).toBeUndefined()
    expect(contact(new Ray(new Vector3(0, 82, 0), direction), panels)).toBeUndefined()
  })
})
