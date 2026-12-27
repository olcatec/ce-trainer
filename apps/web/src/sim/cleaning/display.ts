import { DirectionalLight, HemisphereLight, Scene, WebGLRenderer } from 'three'
import type { Device } from '@/sim/cleaning/devices'
import { Models } from '@/sim/cleaning/models'
import { makeView } from '@/sim/cleaning/view'

/** 図鑑専用の照明と座標。プレイ中の機器の姿勢・汚れは変更しない。 */
export function makeDisplay(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const view = makeView(canvas)
  const models = new Models()
  const scene = new Scene()
  const key = new DirectionalLight(0xfffaf2, 2.25)
  key.position.set(4, 7, 6)
  const rim = new DirectionalLight(0xc2fafa, 1.6)
  rim.position.set(-4, 3, -4)
  scene.add(view.pivot, key, rim, new HemisphereLight(0xffffff, 0xbdd2df, 2))
  let closed = false,
    request = 0,
    frame = 0
  function _draw() {
    if (closed || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      renderer.render(scene, view.camera)
    })
  }
  function _fit() {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    view.fit()
    _draw()
  }
  async function show(device: Device, unit = 0) {
    const id = ++request
    view.local.clear()
    _draw()
    const model = await models.prepare(device, device, unit, unit)
    if (closed || id !== request) return
    view.reset({ device, unit })
    view.pivot.rotation.set(0.16, -0.38, 0)
    view.local.add(model)
    _fit()
  }
  function rotate(dx: number, dy: number) {
    view.move(dx, dy, 1)
    _draw()
  }
  const observer = new ResizeObserver(_fit)
  observer.observe(canvas)
  return {
    show,
    rotate,
    dispose() {
      closed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      models.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
