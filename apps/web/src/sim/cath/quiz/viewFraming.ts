import { Vector3 } from 'three'
import { HeartMotion, type Rhythm } from '@/sim/cath/core'
import type { CoronaryTree } from '@/sim/cath/coronaryCore'
import { contrastSource } from '@/sim/cath/spike/dualInjection'
import { planApexPan, tableOffset } from '@/sim/cath/spike/tablePan'
import { defaultInjection, withAcceptance } from '@/sim/cath/spike/testAorta'
import { coronaryCenter, treeFromCore } from '@/sim/cath/spike/testTree'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import { aimCarmCamera, createCarmCamera, type CarmAngles } from '@/sim/shared/xray/carmCamera'

/** 実際の撮影と同じ心拍・寝台移動で、病変と参照部が見切れる角度の優先度を下げる。 */
export function viewFraming(core: CoronaryTree, indices: number[], rhythm: Rhythm) {
  const tree = treeFromCore(core)
  const side = tree.side[indices[0]!] === 1 ? 1 : 0
  const vessel = side ? 'rca' : 'lca'
  const center = coronaryCenter(tree, side)
  // 供血側から撮影するときは、反対側で逆行性に染まる本幹の両端も画角に含める。
  const targets = [...indices]
  for (const [b, branch] of core.branches.entries()) {
    if (
      tree.side[branch.first] === side ||
      !['RCA', 'LAD', 'LCx', 'RD', 'CD'].includes(core.names[b]!)
    )
      continue
    const cross = []
    for (let j = branch.first; j < branch.first + branch.count; j++)
      if (tree.cross[j * 2 + 1]! > 0) cross.push(j)
    if (cross.length) targets.push(cross[0]!, cross.at(-1)!)
  }
  const frame = core.heart.frame
  const motion = new HeartMotion(frame, rhythm)
  try {
    motion.setWall(core.wall.map)
    const shiftAt = (p: readonly number[], ms: number) => {
      const moved = new Float32Array(3)
      motion.displace(new Float32Array(p), 3, ms, moved)
      return Array.from(moved, (v, i) => v - p[i]!)
    }
    const injection = withAcceptance(defaultInjection(vessel), core.acceptance[side])
    const { model, source } = contrastSource(injection, rhythm)
    model.dispose()
    const pan = planApexPan({ tree, frame, shiftAt }, { [vessel]: source })
    // 0.5 秒刻みで注入終了直後まで調べる。拍動で動く点は角度に依存しない。
    const first = Math.ceil(injection.start_ms / 500)
    const last = Math.ceil((injection.start_ms + injection.duration_ms) / 500)
    const times = Array.from({ length: last - first + 1 }, (_, i) => (first + i) / 2)
    const samples = times.map(seconds => ({
      seconds,
      points: targets.map(i => {
        const rest = new Vector3().fromArray(core.points, i * 5)
        return rest.add(new Vector3().fromArray(shiftAt(rest.toArray(), seconds * 1000)))
      })
    }))
    const camera = createCarmCamera(CINE_PARAMS)
    return (view: CarmAngles) => {
      let edge = 0
      const projected = new Vector3()
      aimCarmCamera(camera, view, CINE_PARAMS, center)
      for (const { seconds, points } of samples) {
        const offset = tableOffset(camera, CINE_PARAMS.collimator, pan, seconds)
        for (const p of points) {
          projected.copy(p)
          if (offset) projected.sub(offset)
          projected.project(camera)
          edge = Math.max(edge, Math.abs(projected.x), Math.abs(projected.y))
        }
      }
      // 512 画素でふちに約 20 画素の余裕をとる。
      return Math.max(0, edge - 0.92) * 5
    }
  } finally {
    motion.dispose()
  }
}
