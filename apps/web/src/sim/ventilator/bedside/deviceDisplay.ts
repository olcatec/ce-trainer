import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { monitorHeight, screenAtlas } from '@/sim/ventilator/screen/atlas'
import { ChartDisplay } from '@/sim/ventilator/bedside/chartDisplay'

/** 3D 用の液晶。筐体の交換時は同じ面を新しい筐体に付け替える。 */
export class DeviceDisplay {
  readonly panel: Mesh<PlaneGeometry, MeshBasicMaterial>
  readonly context: CanvasRenderingContext2D
  private readonly _texture: CanvasTexture

  constructor(width: number, height: number) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('canvas')
    this.context = ctx
    this._texture = new CanvasTexture(canvas)
    this._texture.colorSpace = SRGBColorSpace
    this.panel = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({
        map: this._texture,
        toneMapped: false
      })
    )
    // HDR 合成時に液晶の画素を見分ける。通常の描画先は不透明なキャンバス。
    this.panel.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        '#include <opaque_fragment>\ngl_FragColor.a = 0.;'
      )
    }
  }

  update(): void {
    this._texture.needsUpdate = true
  }

  copy(source: HTMLCanvasElement, y: number, height: number): void {
    const { width: w, height: h } = this.context.canvas
    this.context.drawImage(source, 0, y, source.width, height, 0, 0, w, h)
    this.update()
  }

  dispose(): void {
    this._texture.dispose()
    this.panel.geometry.dispose()
    this.panel.material.dispose()
  }
}

/** PixiJS が描いた同じフレームの上段と下段を、それぞれの画面に転写する。 */
export class BedsideDisplays {
  readonly monitor = new DeviceDisplay(1200, 672)
  readonly control = new DeviceDisplay(1200, 652)
  readonly exam = new DeviceDisplay(1200, 720)
  readonly chart = new ChartDisplay(this.exam)
  private _lastDraw = -Infinity

  draw(source: HTMLCanvasElement, timeS: number, overview: boolean): void {
    if (timeS - this._lastDraw < 1 / 15) return
    const layout = overview ? 'overview' : 'wide'
    const spec = screenAtlas(layout, false)
    const scale = source.width / spec.width
    // 設定の拡大表示から戻るとき、Pixi のリサイズが済むまで直前の波形を残す。
    if (
      Math.abs(spec.topHeight * scale - source.height) > 2 &&
      (!overview || Math.abs(screenAtlas(layout, true).topHeight * scale - source.height) > 2)
    )
      return
    this._lastDraw = timeS
    const split = Math.round(monitorHeight(layout) * scale)
    this.monitor.copy(source, 0, split)
    this.control.copy(source, split, source.height - split)
  }

  dispose(): void {
    this.chart.dispose()
    this.exam.dispose()
    this.control.dispose()
    this.monitor.dispose()
  }
}
