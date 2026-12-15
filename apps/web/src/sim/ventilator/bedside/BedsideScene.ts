/** 1 台のカメラで病室と液晶の間を移動する。WebGL は検査の描画と共有。 */
import {
  ACESFilmicToneMapping,
  type DirectionalLight,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  Vector2,
  WebGLRenderer,
  type WebGLRenderTarget
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Site, View } from '@/sim/ventilator/types'
import { buildBedsideRoom } from '@/sim/ventilator/bedside/bedsideRoom'
import { BedsideDisplays } from '@/sim/ventilator/bedside/deviceDisplay'
import { siteStage } from '@/sim/ventilator/bedside/inspection'
import { Kit } from '@/sim/ventilator/bedside/kit'
import type { Humidification } from '@/sim/ventilator/bedside/look'
import { SiteMarkers } from '@/sim/ventilator/bedside/markers'
import { buildMonitor } from '@/sim/ventilator/bedside/monitorModel'
import { PatientCircuit } from '@/sim/ventilator/bedside/patientCircuit'
import {
  BedsideCamera,
  isScreen,
  type BedsideView,
  type CameraView
} from '@/sim/ventilator/bedside/views'
import { BedsideOverview } from '@/sim/ventilator/bedside/overview'
import { buildWorkstation } from '@/sim/ventilator/bedside/workstation'

export class BedsideScene {
  readonly renderer: WebGLRenderer
  private readonly _scene = new Scene()
  private readonly _kit = new Kit()
  private readonly _displays = new BedsideDisplays()
  private readonly _rig = new BedsideCamera(this._displays)
  private readonly _markers = new SiteMarkers(this._scene)
  private readonly _overview = new BedsideOverview(this._displays, this._markers)
  private _tiled = false
  private readonly _patient: PatientCircuit
  private readonly _keyLight: DirectionalLight
  private readonly _monitor = buildMonitor(this._kit, this._scene, this._displays.monitor)
  private readonly _pc = buildWorkstation(this._kit, this._scene, this._displays.exam)
  private _environment: WebGLRenderTarget | null = null
  private _size = new Vector2(1, 1)

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.76
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this._keyLight = buildBedsideRoom(this._kit, this._scene)
    this._patient = new PatientCircuit(this._kit, this._scene, this._displays)
    this.restore()
  }

  restore(): void {
    this._environment?.dispose()
    const pmrem = new PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this._environment = pmrem.fromScene(room, 0.04)
    pmrem.dispose()
    room.dispose()
    this._scene.environment = this._environment.texture
    this._scene.environmentIntensity = 0.31
    this._keyLight.shadow.needsUpdate = true
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return
    this._size.set(width, height)
    this.renderer.setSize(width, height, false)
    this._rig.resize(width, height)
    this._overview.resize(width, height)
  }

  move(view: CameraView, animate: boolean): void {
    this._tiled = view === 'overview'
    this._rig.move(view === 'overview' ? 'room' : view, animate && !this._tiled)
  }

  setView(
    view: View | null,
    humidification: Humidification,
    images: Record<number, string>,
    failed: boolean
  ): void {
    if (this._patient.sync(view, humidification)) {
      this._keyLight.shadow.needsUpdate = true
      if (this._rig.view === 'control' && this._rig.progress === 1) this._rig.move('control', false)
    }
    this._markers.set(this._patient.anchors, view?.inspect_sites ?? [], site =>
      siteStage(view, site)
    )
    this._displays.chart.sync(view, images, failed)
  }

  pushSamples(samples: Float32Array, channels: number): void {
    this._patient.pushSamples(samples, channels)
  }

  select(site: Site | null): void {
    this._markers.select(site)
  }

  render(timeS: number, source: HTMLCanvasElement | null): number {
    this._rig.update(timeS)
    this._patient.update(timeS)
    if (source) this._displays.draw(source, timeS, this._tiled)
    const { camera, view, progress } = this._rig
    // 移動中は塗る画素を減らし、止まったフレームで元の解像度に戻す。
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5) * (progress < 1 ? 0.72 : 1)
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio)
    if (this._tiled) {
      this._overview.render(this.renderer, this._scene, timeS)
      return 1
    }
    this._markers.visible = (view === 'patient' || view === 'device') && progress > 0.85
    this._markers.face(camera, timeS)
    this.renderer.render(this._scene, camera)
    return progress
  }

  pick(x: number, y: number): { site?: Site; view?: BedsideView } {
    if (this._tiled) {
      const site = this._overview.pick(x, y)
      return site ? { site } : {}
    }
    const { x: width, y: height } = this._size
    const point = new Vector2((2 * x) / width - 1, 1 - (2 * y) / height)
    if (this._markers.visible) {
      const site = this._rig.pickSite(this._markers.positions(), point, width, height)
      if (site) return { site }
    }
    const view = this._rig.target(point, {
      monitor: this._monitor,
      exam: this._pc,
      control: this._patient.ventilator,
      patient: this._patient.patient,
      device: this._patient.hoses
    })
    if (view) return { view }
    return isScreen(this._rig.view) ? { view: 'room' } : {}
  }

  dispose(loseContext: boolean): void {
    this._markers.dispose()
    this._patient.dispose()
    this._kit.dispose()
    this._displays.dispose()
    this._environment?.dispose()
    this._keyLight.shadow.dispose()
    this.renderer.dispose()
    if (loseContext) this.renderer.forceContextLoss()
  }
}
