/** コア(WebAssembly)の、大動脈の基部・カテーテル・注入と逆流の薄い包み。項目名はコアの型と同じ(JSON で渡す) */
import { AortaRoot, Injection } from '@/wasm/sim-cath/sim_cath'
import { readCoronaryTree, type CoronaryTree, type TreeSpec } from './coronaryCore'
import { rhythmJson, type Rhythm } from './core'

export type Vec3 = [number, number, number]

/** 大動脈の形の指定(患者の座標・mm)。コアの AortaSpec と同じ */
export interface AortaSpec {
  annulus: Vec3
  axis: Vec3
  anterior: Vec3
  annulus_radius_mm: number
  sinus_radius_mm: number
  sinus_height_mm: number
  stj_radius_mm: number
  ascending_radius_mm: number
  arch_radius_mm: number
  descending_radius_mm: number
  left_ostium_height_mm: number
  right_ostium_height_mm: number
  right_ostium_angle_deg: number
  ostia_separation_deg: number
  centerline: Vec3[]
  arch_start: number
  arch_end: number
  brachiocephalic: Vec3[]
  left_subclavian: Vec3[]
}

export type VesselName = 'lca' | 'rca'
export type CatheterKind = 'jl' | 'jr' | 'il'
export type Approach = 'femoral' | 'right_arm' | 'left_arm'

/** カテーテルの指定。コアの CatheterSpec と同じ */
export interface CatheterSpec {
  kind: CatheterKind
  approach: Approach
  /** かける冠動脈(JL は左だけ・JR は右だけ・IL は左右) */
  vessel: VesselName
  /** 番号(JL 4 なら 4) */
  size: number
  /** 太さ(Fr) */
  french: number
  /** 入口部に入る深さ(mm) */
  depth_mm: number
}

/** 造影剤の注入と逆流の指定。コアの RefluxSpec と同じ */
export interface RefluxSpec {
  start_ms: number
  duration_ms: number
  /** 注入の速さ(µL/秒) */
  rate_ul_s: number
  /** 冠動脈の流れ(µL/秒): 収縮期と拡張期 */
  flow_systole_ul_s: number
  flow_diastole_ul_s: number
  /** 洞の、造影剤が溜まる所の容量(µL) */
  pool_volume_ul: number
  /** 1 回の収縮の後に、洞に残る割合(0〜1) */
  residual_per_beat: number
  /** 収縮期に、あふれた造影剤が上行大動脈へ流れていく強さ(0〜1) */
  plume: number
}

export interface Ostium {
  position: Vec3
  /** 大動脈の壁から外へ(冠動脈が出ていく向き) */
  outward: Vec3
}

/** カスプの中で造影剤が溜まる所(楕円体) */
export interface SinusPool {
  center: Vec3
  axes: [Vec3, Vec3, Vec3]
  radii: Vec3
}

/** かかった状態のカテーテルの形 */
export interface CatheterShape {
  /** 道筋の点(手元の側 → 先。1 mm ごと。xyz の並び) */
  points: Float32Array
  radiusMm: number
  vessel: VesselName
  /** 対側の壁にもたれる点(JR には無い) */
  contact: Vec3 | null
  /** 腕と対側の壁の角度(度。JR には無い) */
  contactAngleDeg: number | null
  tipDirection: Vec3
}

const _vec = (values: ArrayLike<number>, at: number): Vec3 => [
  values[at]!,
  values[at + 1]!,
  values[at + 2]!
]

/** 大動脈の基部。入口部・カスプの位置と、カテーテルの道筋を出す */
export class AortaModel {
  private readonly _root: AortaRoot

  constructor(spec: AortaSpec) {
    this._root = new AortaRoot(JSON.stringify(spec))
  }

  ostium(vessel: VesselName): Ostium {
    const values = this._root.ostium(vessel === 'rca')
    return { position: _vec(values, 0), outward: _vec(values, 3) }
  }

  sinusPool(vessel: VesselName): SinusPool {
    const values = this._root.sinus_pool(vessel === 'rca')
    return {
      center: _vec(values, 0),
      axes: [_vec(values, 3), _vec(values, 6), _vec(values, 9)],
      radii: _vec(values, 12)
    }
  }

  /** あふれた造影剤が上行大動脈へ流れていく道筋(入口部から上へ。xyz の並び) */
  plumeLine(vessel: VesselName, lengthMm: number): Float32Array {
    return this._root.plume_line(vessel === 'rca', lengthMm)
  }

  /** カテーテルの道筋。かけられない組み合わせ(JL を右など)は例外 */
  catheter(spec: CatheterSpec): CatheterShape {
    const shape = this._root.catheter(JSON.stringify(spec))
    try {
      const contact = shape.contact()
      const angle = shape.contact_angle_deg()
      return {
        points: shape.points(),
        radiusMm: shape.radius_mm(),
        vessel: shape.right() ? 'rca' : 'lca',
        contact: contact.length === 3 ? _vec(contact, 0) : null,
        contactAngleDeg: Number.isNaN(angle) ? null : angle,
        tipDirection: _vec(shape.tip_direction(), 0)
      }
    } finally {
      shape.free()
    }
  }

  /** 冠動脈の木(入口部はこの大動脈のもの) */
  coronaryTree(spec: TreeSpec): CoronaryTree {
    const { wall, ...core } = spec
    return readCoronaryTree(this._root.tree(JSON.stringify(core)), wall)
  }

  dispose(): void {
    this._root.free()
  }
}

/** ある時刻の、注入と逆流の状態(濃さは 0〜1) */
export interface InjectionState {
  /** カテーテルの内腔 */
  catheter: number
  /** 冠動脈に入る血液 */
  inlet: number
  /** 洞に溜まった造影剤 */
  pool: number
  /** 上行大動脈へ流れていく造影剤 */
  plume: number
  /** その瞬間に洞へあふれている量(µL/秒) */
  refluxUlS: number
  /** いまの拍の駆出の進んだ割合(0〜1。駆出の前は 0、終わった後は 1) */
  ejection: number
  /** 駆出が終わってからの時間(ms) */
  sinceEjectionMs: number
  /** 動画の始まりからの、駆出の間の時間の合計(ms。増え続ける) */
  transportMs: number
  /** 直近の駆出が始まったときの、洞に溜まっていた濃さ(いまとの差が、その駆出で吸い出された分) */
  poolBeforeEjection: number
}

export class InjectionModel {
  private readonly _injection: Injection

  /** rhythm は拍動と同じもの(RR のゆらぎがあれば、流れの拡張期・収縮期も拍ごとに変わる) */
  constructor(spec: RefluxSpec, rhythm: Rhythm | number) {
    this._injection = new Injection(JSON.stringify(spec), rhythmJson(rhythm))
  }

  state(ms: number): InjectionState {
    const [
      catheter,
      inlet,
      pool,
      plume,
      refluxUlS,
      ejection,
      sinceEjectionMs,
      transportMs,
      poolBeforeEjection
    ] = this._injection.state(ms)
    return {
      catheter: catheter!,
      inlet: inlet!,
      pool: pool!,
      plume: plume!,
      refluxUlS: refluxUlS!,
      ejection: ejection!,
      sinceEjectionMs: sinceEjectionMs!,
      transportMs: transportMs!,
      poolBeforeEjection: poolBeforeEjection!
    }
  }

  /** 冠動脈に入る濃さを、step ms ごとに count 個(血管の中の造影剤の流れに使う) */
  inletCurve(stepMs: number, count: number, arterial = false): Float32Array {
    return this._injection.inlet_curve(stepMs, count, arterial)
  }

  /** 冠動脈の流れで進む時間(ms)を step ms ごとに count 個。点に届くまでの時間は、この時間で数える */
  flowTimeCurve(stepMs: number, count: number): Float32Array {
    return this._injection.flow_time_curve(stepMs, count)
  }

  dispose(): void {
    this._injection.free()
  }
}
