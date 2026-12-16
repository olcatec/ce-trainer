import { Vector2, type Scene, type WebGLRenderer } from 'three'
import type { RoomLighting } from '@/sim/ventilator/bedside/roomLighting'
import type { Site } from '@/sim/ventilator/types'
import type { BedsideDisplays } from '@/sim/ventilator/bedside/deviceDisplay'
import type { SiteMarkers } from '@/sim/ventilator/bedside/markers'
import { BedsideCamera, type CameraFrame } from '@/sim/ventilator/bedside/views'

/** まとめて見るときだけ、同じ病室を上下に分けて描く。カメラごとに輪を向け直す。 */
export class BedsideOverview {
  private readonly _patient: BedsideCamera
  private readonly _device: BedsideCamera
  private _width = 1
  private _height = 1

  constructor(
    displays: BedsideDisplays,
    private readonly _markers: SiteMarkers
  ) {
    this._patient = new BedsideCamera(displays)
    this._device = new BedsideCamera(displays)
    this._patient.move('patient', false)
    this._device.move('device', false)
  }

  resize(width: number, height: number, frame?: CameraFrame): void {
    this._width = width
    this._height = height
    const top = Math.ceil(height / 2)
    this._patient.resize(width, top, frame && { ...frame, height: top - frame.y })
    this._device.resize(
      width,
      height - top,
      frame && { ...frame, y: 0, height: frame.y + frame.height - top }
    )
  }

  render(renderer: WebGLRenderer, lighting: RoomLighting, scene: Scene, timeS: number): void {
    const bottom = Math.floor(this._height / 2)
    const draw = (rig: BedsideCamera, y: number, h: number) => {
      renderer.setViewport(0, y, this._width, h)
      renderer.setScissor(0, y, this._width, h)
      this._markers.face(rig.camera, timeS)
      lighting.draw(scene, rig.camera, true)
    }
    this._markers.visible = true
    renderer.setScissorTest(true)
    try {
      draw(this._patient, bottom, this._height - bottom)
      draw(this._device, 0, bottom)
    } finally {
      // レントゲンの描画へ貸す前に全体へ戻す。
      renderer.setScissorTest(false)
      renderer.setViewport(0, 0, this._width, this._height)
      renderer.setScissor(0, 0, this._width, this._height)
    }
  }

  pick(x: number, y: number): Site | null {
    const top = Math.ceil(this._height / 2)
    const upper = y < top
    const height = upper ? top : this._height - top
    const point = new Vector2((2 * x) / this._width - 1, 1 - (2 * (upper ? y : y - top)) / height)
    const rig = upper ? this._patient : this._device
    return rig.pickSite(this._markers.positions(), point, this._width, height)
  }
}
