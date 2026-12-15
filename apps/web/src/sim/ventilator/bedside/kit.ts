/**
 * three.js の基本の形(箱・円柱・球・カプセル・管)を作る小さな道具。作った形と材質を覚えておき、まとめて捨てる。
 * 素材(glb)は使わない(容量より実装を先に。オーナー指示 2026-12-09)。
 * 材質は色ごとに使い回す(フェルトの人形に近い、つやの少ない材質が既定)
 */
import {
  BoxGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Object3D
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export type Vec3 = [number, number, number]

export interface Look {
  color: number
  roughness?: number
  metalness?: number
  opacity?: number
  emissive?: number
}

export class Kit {
  private readonly _geometries = new Set<BufferGeometry>()
  private readonly _materials = new Map<string, MeshStandardMaterial>()

  material(look: Look): MeshStandardMaterial {
    const key = `${look.color}|${look.roughness ?? 0.9}|${look.metalness ?? 0}|${look.opacity ?? 1}|${look.emissive ?? 0}`
    let material = this._materials.get(key)
    if (!material) {
      const opacity = look.opacity ?? 1
      material = new MeshStandardMaterial({
        color: look.color,
        roughness: look.roughness ?? 0.9,
        metalness: look.metalness ?? 0,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1,
        emissive: look.emissive ?? 0
      })
      this._materials.set(key, material)
    }
    return material
  }

  /** 材質を個別に持つ(人形の肌のように、色を毎フレーム変えるもの) */
  ownMaterial(look: Look): MeshStandardMaterial {
    const material = this.material({ ...look, roughness: (look.roughness ?? 0.9) + 1e-6 })
    const own = material.clone()
    this._materials.set(`own-${this._materials.size}`, own)
    return own
  }

  mesh(geometry: BufferGeometry, look: Look | MeshStandardMaterial, parent: Object3D): Mesh {
    this._geometries.add(geometry)
    const material = look instanceof MeshStandardMaterial ? look : this.material(look)
    const mesh = new Mesh(geometry, material)
    parent.add(mesh)
    return mesh
  }

  box(size: Vec3, at: Vec3, look: Look, parent: Object3D): Mesh {
    const mesh = this.mesh(new BoxGeometry(...size), look, parent)
    mesh.position.set(...at)
    return mesh
  }

  roundedBox(size: Vec3, at: Vec3, radius: number, look: Look, parent: Object3D): Mesh {
    const mesh = this.mesh(new RoundedBoxGeometry(...size, 2, radius), look, parent)
    mesh.position.set(...at)
    return mesh
  }

  /** 縦(y 軸)の円柱 */
  cylinder(
    radius: number,
    height: number,
    at: Vec3,
    look: Look,
    parent: Object3D,
    top = radius
  ): Mesh {
    const mesh = this.mesh(new CylinderGeometry(top, radius, height, 20), look, parent)
    mesh.position.set(...at)
    return mesh
  }

  /** 球(scale で楕円体にする) */
  sphere(
    radius: number,
    at: Vec3,
    look: Look | MeshStandardMaterial,
    parent: Object3D,
    scale?: Vec3
  ): Mesh {
    const mesh = this.mesh(new SphereGeometry(radius, 24, 16), look, parent)
    mesh.position.set(...at)
    if (scale) mesh.scale.set(...scale)
    return mesh
  }

  /** a から b へのカプセル(腕・脚・首の筋) */
  capsule(
    radius: number,
    a: Vec3,
    b: Vec3,
    look: Look | MeshStandardMaterial,
    parent: Object3D
  ): Mesh {
    const start = new Vector3(...a)
    const end = new Vector3(...b)
    const length = start.distanceTo(end)
    const mesh = this.mesh(
      new CapsuleGeometry(radius, Math.max(0.001, length), 6, 14),
      look,
      parent
    )
    mesh.position.copy(start).add(end).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), end.sub(start).normalize())
    return mesh
  }

  torus(
    radius: number,
    tube: number,
    at: Vec3,
    look: Look | MeshStandardMaterial,
    parent: Object3D,
    arc = Math.PI * 2
  ): Mesh {
    const mesh = this.mesh(new TorusGeometry(radius, tube, 10, 32, arc), look, parent)
    mesh.position.set(...at)
    return mesh
  }

  /** 点を通る管(回路の枝・パイロットチューブ)。from・to は 0〜1 の範囲で一部だけ作る */
  tube(points: Vec3[], radius: number, look: Look, parent: Object3D, from = 0, to = 1): Mesh {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)))
    const part = from > 0 || to < 1 ? _slice(curve, from, to) : curve
    return this.mesh(new TubeGeometry(part, 48, radius, 10, false), look, parent)
  }

  /** 上(+y)の半球(マスクの殻) */
  domeGeometry(): SphereGeometry {
    return new SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)
  }

  /** 固定部品をまとめたら、元の頂点配列を保持しない。 */
  release(geometry: BufferGeometry): void {
    if (this._geometries.delete(geometry)) geometry.dispose()
  }

  dispose(): void {
    for (const geometry of this._geometries) geometry.dispose()
    for (const material of this._materials.values()) material.dispose()
    this._geometries.clear()
    this._materials.clear()
  }
}

function _slice(curve: CatmullRomCurve3, from: number, to: number): CatmullRomCurve3 {
  const points: Vector3[] = []
  for (let i = 0; i <= 12; i++) points.push(curve.getPointAt(from + ((to - from) * i) / 12))
  return new CatmullRomCurve3(points)
}

/** 曲線の上の点(0〜1) */
export function pointOn(points: Vec3[], at: number): Vec3 {
  const p = new CatmullRomCurve3(points.map(q => new Vector3(...q))).getPointAt(at)
  return [p.x, p.y, p.z]
}
