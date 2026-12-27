import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createCarmModel, ISO } from '@/sim/cath/room/carmModel'
import { ROOM_CAMERA, roomFieldOfView } from '@/sim/cath/room/roomScene'

describe('カテ室の構図', () => {
  it.each([1, 4 / 3, 16 / 10, 2])(
    '縦横比 %f で頭と正面の管球は左、足は右を向き、回転しても検出器の中心が見える',
    aspect => {
      const camera = new PerspectiveCamera(roomFieldOfView(aspect), aspect, 0.1, 30)
      camera.position.copy(ROOM_CAMERA.position)
      camera.lookAt(ROOM_CAMERA.target)
      camera.updateMatrixWorld()
      const head = ISO.clone()
        .add(new Vector3(0, 0.02, 0.46))
        .project(camera)
      const feet = ISO.clone()
        .add(new Vector3(0, 0, -1.45))
        .project(camera)
      expect(head.x).toBeLessThan(0)
      expect(feet.x).toBeGreaterThan(0)
      const model = createCarmModel()
      try {
        for (const lao of [-90, -45, 0, 45, 90]) {
          for (const cranial of [-45, 0, 45]) {
            model.setAngles({ lao, cranial })
            const { source, detector } = model.beam()
            detector.project(camera)
            expect(Math.max(Math.abs(detector.x), Math.abs(detector.y))).toBeLessThan(1)
            if (lao === 0 && cranial === 0) expect(source.project(camera).x).toBeLessThan(0)
          }
        }
      } finally {
        model.dispose()
      }
    }
  )
})
