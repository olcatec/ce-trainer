import { Group, Vector3, type Scene } from 'three'
import type { Site, View } from '@/sim/ventilator/types'
import { AirwayModel } from '@/sim/ventilator/bedside/airwayModel'
import { ventPlug } from '@/sim/ventilator/bedside/bedsidePower'
import { buildCircuit } from '@/sim/ventilator/bedside/circuitModel'
import type { BedsideDisplays } from '@/sim/ventilator/bedside/deviceDisplay'
import { buildDevice } from '@/sim/ventilator/bedside/deviceModel'
import { DollModel } from '@/sim/ventilator/bedside/dollModel'
import { Kit, type Vec3 } from '@/sim/ventilator/bedside/kit'
import {
  circuitKey,
  circuitSpec,
  patientLook,
  type Humidification,
  type PatientLook,
  type CircuitSpec
} from '@/sim/ventilator/bedside/look'
import { REST_POSE, easePose, latestPose } from '@/sim/ventilator/bedside/motion'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

/** 機器と回路を別々に保持して、結露や外れの変化では回路だけ作り直す。 */
export class PatientCircuit {
  readonly patient = new Group()
  readonly ventilator = new Group()
  readonly hoses = new Group()
  anchors: Partial<Record<Site, Vec3>> = {}
  private readonly _doll: DollModel
  private readonly _syncPlug: ReturnType<typeof ventPlug>
  private readonly _deviceKit: Kit
  private readonly _hoseKit: Kit
  private _device: ReturnType<typeof buildDevice> | null = null
  private _airway: AirwayModel | null = null
  private _deviceKey = ''
  private _circuitKey = ''
  private _target = REST_POSE
  private _pose = REST_POSE
  private _look: PatientLook | null = null

  constructor(
    kit: Kit,
    scene: Scene,
    private readonly _displays: BedsideDisplays,
    sex: 'male' | 'female',
    infusionOutlet: Vec3,
    invalidate: () => void
  ) {
    scene.add(this.patient, this.ventilator, this.hoses)
    this._syncPlug = ventPlug(kit, scene)
    this._deviceKit = new Kit(kit.lite)
    this._hoseKit = new Kit(kit.lite)
    this._doll = new DollModel(kit, this.patient, sex, infusionOutlet, invalidate)
    joinStatic(kit, this._doll.bed)
  }

  sync(view: View | null, humidification: Humidification): boolean {
    this._syncPlug(view)
    this._look = patientLook(view)
    const spec = circuitSpec(view, humidification)
    const key = circuitKey(spec)
    if (key === this._circuitKey) return false
    this._circuitKey = key
    const deviceKey = spec.interface + spec.humidification
    if (deviceKey !== this._deviceKey) {
      this._deviceKey = deviceKey
      this.ventilator.clear()
      this._deviceKit.dispose()
      this._device = buildDevice(
        this._deviceKit,
        this.ventilator,
        spec.interface === 'mask',
        spec.humidification === 'heated',
        this._displays.control
      )
    }
    this._rebuild(spec)
    return true
  }

  private _rebuild(spec: CircuitSpec): void {
    const device = this._device
    if (!device) return
    this._airway?.dispose()
    this.hoses.clear()
    this._hoseKit.dispose()
    this._airway = new AirwayModel(this._hoseKit, this._doll.head, spec.interface, spec.mask)
    const a = this._airway.anchors
    const port = this._doll.toWorld(a.port)
    const tip = this._doll.toWorld([
      a.port[0] + a.outward[0],
      a.port[1] + a.outward[1],
      a.port[2] + a.outward[2]
    ])
    const outward = new Vector3(...tip).sub(new Vector3(...port)).normalize()
    const circuit = buildCircuit(this._hoseKit, this.hoses, spec, device, {
      port,
      outward: [outward.x, outward.y, outward.z]
    })
    const airwaySites = Object.fromEntries(
      Object.entries(a.sites).map(([site, at]) => [site, this._doll.toWorld(at)])
    )
    this.anchors = { ...device.sites, ...circuit, ...airwaySites }
  }

  pushSamples(samples: Float32Array, channels: number): void {
    const pose = latestPose(samples, channels)
    if (pose) this._target = pose
  }

  update(timeS: number): void {
    this._pose = easePose(this._pose, this._target, 0.5)
    this._doll.update(this._pose, this._look, timeS)
    this._airway?.update(this._look?.maskLeak ?? 0, Math.max(0, this._pose.chest))
  }

  dispose(): void {
    this._doll.dispose()
    this._airway?.dispose()
    this._deviceKit.dispose()
    this._hoseKit.dispose()
  }
}
