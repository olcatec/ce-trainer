/**
 * 呼吸回路(場面の座標)。組みと見える異常(look.ts の CircuitSpec)が変わったら作り直す。
 * - 気管チューブ: 二重回路。吸気の枝(加温加湿器のチャンバーから。人工鼻の症例は吸気口から)と、
 *   呼気の枝(Y ピースから呼気側のフィルターへ)。どちらもベッドの横で垂れ、呼気の枝のいちばん低い所にウォータートラップ。
 *   Y ピース → カテーテルマウント(人工鼻の症例は人工鼻)→ 気管チューブ
 * - NPPV: 一本回路(加温加湿器から)の途中にウォータートラップ、マスクのエルボーへ
 * - 見える異常: 枝の低い所の水(low は短く・high は長く)・ウォータートラップの水の量・Y ピースの外れ(端が離れて落ちる)
 */
import { CatmullRomCurve3, Group, Vector3, type Object3D } from 'three'
import { buildHose } from '@/sim/ventilator/bedside/corrugatedHose'
import type { Site } from '@/sim/ventilator/types'
import type { DeviceAnchors } from '@/sim/ventilator/bedside/deviceModel'
import { pointOn, type Kit, type Vec3 } from '@/sim/ventilator/bedside/kit'
import type { CircuitSpec } from '@/sim/ventilator/bedside/look'

/** 回路の端(場面の座標) */
export interface PatientEnd {
  port: Vec3
  outward: Vec3
}

const _INSP = { color: 0x62b7d9, roughness: 0.28, opacity: 0.72 }
const _EXP = { color: 0xe3edee, roughness: 0.32, opacity: 0.76 }
const _PART = { color: 0xcfd8de, roughness: 0.4 }
const _WATER = { color: 0x1d6fd1, roughness: 0.1, opacity: 0.95, emissive: 0x0b3a7a }
const _TRAP_FILL = { normal: 0.1, low: 0.5, high: 0.92 } as const
const _R = 0.011

const _add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]

export function buildCircuit(
  kit: Kit,
  parent: Object3D,
  spec: CircuitSpec,
  device: DeviceAnchors,
  end: PatientEnd
): Partial<Record<Site, Vec3>> {
  const g = new Group()
  parent.add(g)
  const sites: Partial<Record<Site, Vec3>> = {}
  const hme = spec.interface === 'tube' && spec.humidification === 'hme'
  // 人工鼻は気管チューブと Y ピースの間
  let socket = end.port
  if (hme) {
    const at = _add(end.port, end.outward, 0.04)
    const body = kit.cylinder(0.03, 0.05, at, { color: 0xeef4f7, roughness: 0.3, opacity: 0.85 }, g)
    body.rotation.z = Math.PI / 2
    kit.cylinder(0.031, 0.008, at, { color: 0x3b82c4 }, g).rotation.z = Math.PI / 2
    sites.humidifier = at
    socket = _add(end.port, end.outward, 0.075)
    kit.tube([end.port, socket], 0.01, _PART, g)
  }
  const join = _add(socket, end.outward, spec.interface === 'tube' ? 0.06 : 0.02)
  // 外れ: Y ピース(一本回路の端)が離れて、ベッドの上へ落ちる
  const y: Vec3 = spec.disconnected ? _add(join, [0.08, -0.12, 0.07]) : join
  if (spec.interface === 'tube') {
    const mountEnd = spec.disconnected ? _add(socket, end.outward, 0.025) : join
    buildHose(kit, g, [socket, mountEnd], 0.009, _PART)
  }
  if (spec.interface === 'mask' && !spec.disconnected) kit.tube([socket, y], 0.01, _PART, g)
  kit.sphere(0.016, y, _PART, g)
  const support = device.support
  sites.y_piece = y
  if (device.chamberIn) buildHose(kit, g, _feed(device.inspPort, device.chamberIn), _R, _INSP)
  const start = device.chamberOut ?? device.inspPort
  const inspY = _add(y, [0.025, 0, -0.02])
  const insp = _limb(start, inspY, support.insp, -0.07, device.chamberOut ? 0.366 : 0.5)
  buildHose(kit, g, insp, _R, _INSP)
  kit.tube([inspY, y], _R * 0.9, _PART, g)
  sites.insp_limb = pointOn(insp, 0.82)
  _limbWater(kit, g, insp, spec.water.insp_limb)
  let trapAt: Vec3
  if (spec.interface === 'tube' && device.expPort) {
    const expY = _add(y, [0.025, 0, 0.02])
    const exp = _limb(device.expPort, expY, support.exp, 0.092, 0.446)
    buildHose(kit, g, exp, _R, _EXP)
    kit.tube([expY, y], _R * 0.9, _PART, g)
    sites.exp_limb = pointOn(exp, 0.645)
    _limbWater(kit, g, exp, spec.water.exp_limb)
    trapAt = exp[1]!
  } else {
    trapAt = insp[1]!
  }
  sites.water_trap = _trap(kit, g, trapAt, spec.water.water_trap)
  return sites
}

/** 吸気口からチャンバーの入口への短い管 */
function _feed(from: Vec3, to: Vec3): Vec3[] {
  return [from, _add(from, [0, -0.06, 0.04]), _add(to, [0, 0.1, 0.02]), to]
}

/** 本体からベッドの横で垂れて、患者の端へ上がる枝(lowY がいちばん低い所の高さ) */
function _limb(from: Vec3, to: Vec3, support: Vec3, dz: number, lowY: number): Vec3[] {
  // ベッドの縁(x 0.48)より外で垂れる(マットレスに隠れないように)
  const sag: Vec3 = [
    Math.max((from[0] + to[0]) / 2 + 0.06, 0.64),
    lowY,
    (from[2] + to[2]) / 2 + 0.12 + dz
  ]
  // 柵の外で立ち上がり、ホルダーは水平に通る。患者側だけにたるみを持たせる。
  const bend: Vec3 = [0.582 - dz * 0.29, 0.874 - dz * 0.17, support[2] + 0.132]
  const lead: Vec3 = [0.47 - dz * 0.09, support[1] - 0.031, support[2] + 0.012]
  const slack: Vec3 = [
    (to[0] + support[0]) * 0.5,
    (support[1] + to[1]) * 0.5 - 0.022,
    (to[2] + support[2]) * 0.5
  ]
  return [from, sag, bend, lead, support, slack, to]
}

/** 枝の低い所にたまった水(管の中の下側に見える) */
function _limbWater(kit: Kit, g: Object3D, limb: Vec3[], level: 'low' | 'high' | undefined): void {
  if (!level) return
  const half = level === 'high' ? 0.12 : 0.05
  const curve = new CatmullRomCurve3(limb.map(p => new Vector3(...p)))
  const lengths = curve.getLengths(100)
  const center = lengths[Math.round(100 / (limb.length - 1))]! / lengths[100]!
  const water = kit.tube(limb, _R * 0.72, _WATER, g, Math.max(0, center - half), center + half)
  water.position.y = -_R * 0.3
}

/** 下へぶら下がるウォータートラップのカップ(水の量の段階) */
function _trap(kit: Kit, g: Object3D, at: Vec3, level: 'low' | 'high' | undefined): Vec3 {
  kit.cylinder(0.012, 0.035, _add(at, [0, -0.025, 0]), _PART, g)
  const cup = _add(at, [0, -0.08, 0])
  kit.cylinder(0.026, 0.08, cup, { color: 0xeef4f8, roughness: 0.15, opacity: 0.4 }, g, 0.028)
  kit.cylinder(0.028, 0.012, _add(cup, [0, 0.04, 0]), _PART, g)
  kit.torus(0.025, 0.0023, _add(cup, [0, -0.037, 0]), _PART, g).rotation.x = Math.PI / 2
  const fill = _TRAP_FILL[level ?? 'normal']
  const h = 0.074 * fill
  kit.cylinder(0.023, h, _add(cup, [0, -0.037 + h / 2, 0]), _WATER, g)
  return cup
}
