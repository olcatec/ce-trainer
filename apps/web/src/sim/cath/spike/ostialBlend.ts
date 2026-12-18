/** 冠動脈の造影柱の始まりを、カスプへあふれる造影剤になじませる。透視の厚みだけを扱う。 */
import { Vector3, type Scene } from 'three'
import type { AortaModel, InjectionState, VesselName } from '@/sim/cath/aortaCore'
import type { CoronaryTree } from '@/sim/cath/coronaryCore'
import { POINT_STRIDE, VesselLayer } from '@/sim/cath/xray/vesselLayer'

export type OstialStates = Partial<Record<VesselName, InjectionState>>

/** 逆流が弱いときは溜まりへ薄くつなぎ、強いときも溜まりとの重なりが黒く潰れないようにする。 */
export function spillDensity({
  pool,
  refluxUlS
}: Pick<InjectionState, 'pool' | 'refluxUlS'>): number {
  const flow = refluxUlS / (refluxUlS + 500)
  const fill = pool / (pool + 0.08)
  return (0.21 * flow + 0.22 * fill) / (1 + 4 * pool)
}

/** 入口の最初の区間と、入口から洞の中へ向かう部分。どちらも中心から縁へ放物線状に薄める。 */
export function createOstialBlend(scene: Scene, aorta: AortaModel, tree: CoronaryTree) {
  const roots = tree.branches
    .filter(({ count }, i) => tree.branchOrigins[i] === -1 && count >= 2)
    .map(({ first, count }) => {
      const vessel: VesselName = tree.side[first] === 0 ? 'lca' : 'rca'
      const offset = first * POINT_STRIDE
      const inward = new Vector3(...aorta.sinusPool(vessel).center)
        .sub(new Vector3().fromArray(tree.points, offset))
        .normalize()
      // 短い左主幹部では最初の約 2 mm にも狭窄がかかる。径が落ちるときは入口の一点だけに限る。
      const radius = (i: number) => tree.points[offset + i * POINT_STRIDE + 3]!
      const preserve = count < 3 || Math.min(radius(1), radius(2)) < 0.98 * radius(0)
      return { vessel, offset, inward, preserve }
    })
  const branches = roots.flatMap((_, i) => [
    { first: i * 8, count: 4 },
    { first: i * 8 + 4, count: 4 }
  ])
  const layer = new VesselLayer(branches, 'iodine', 'blush')
  scene.add(layer.mesh)
  const samples = new Float32Array(roots.length * 8 * POINT_STRIDE)
  const origin = new Vector3()
  const axis = new Vector3()
  let at = 0
  function sample(direction: Vector3, distance: number, radius: number, density: number) {
    samples[at++] = origin.x + direction.x * distance
    samples[at++] = origin.y + direction.y * distance
    samples[at++] = origin.z + direction.z * distance
    samples[at++] = radius
    samples[at++] = density
  }
  return {
    segments: layer.segments,
    /** 病変などが元の濃さを読み終えてから、注入側の最初の 2 点だけを受け持つ。 */
    update(points: Float32Array, states: OstialStates) {
      at = 0
      for (const { vessel, offset, inward, preserve } of roots) {
        const state = states[vessel]
        const density = state ? points[offset + 4]! : 0
        const r = points[offset + 3]!
        const next = offset + POINT_STRIDE
        if (state) {
          points[offset + 4] = 0
          if (!preserve) points[next + 4]! *= 0.52
        }
        origin.fromArray(points, offset)
        axis.fromArray(points, next).sub(origin)
        const step = axis.length()
        axis.normalize()
        // 拍動後の血管の向きに合わせる。次の点までに縁の柔らかい成分を消す。
        const width = (preserve ? 1 : 1.22) * r
        sample(axis, step, width, 0)
        sample(axis, 0, width, density * 0.39)
        sample(axis, -0.5 * r, width, density * 0.14)
        sample(axis, -1.25 * r, width, 0)
        // 血管の延長線と洞の中心は一致しない。あふれる分だけを洞の溜まりへ広げる。
        const spill = state ? density * spillDensity(state) : 0
        const spread = (preserve ? 1 : 1.55) * r
        sample(inward, -0.45 * r, spread, 0)
        sample(inward, 0.35 * r, spread, spill)
        sample(inward, 1.45 * r, spread, spill * 0.55)
        sample(inward, 3 * r, spread, 0)
      }
      layer.update(samples)
    },
    dispose() {
      scene.remove(layer.mesh)
      layer.dispose()
    }
  }
}
