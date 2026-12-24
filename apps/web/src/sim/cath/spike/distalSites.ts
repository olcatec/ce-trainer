/** 名前のある側枝の遠位部と、幹の細くなった部分から出る枝の候補。 */
import { seededRandom } from '@/sim/cath/anatomy/treeTools'
import { SEGMENT_LABELS, type TreeSpec } from '@/sim/cath/coronaryCore'
import { arterialStepMm, type TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

export function* distalSites(tree: TestTree, names: string[], spec: TreeSpec) {
  const blocked = new Set(spec.lesions.map(l => l.segment))
  const density = spec.twigs_pct / 100
  for (const [b, { first, count }] of tree.branches.entries()) {
    const name = names[b]!
    const trunk = /^(LAD|LCx|RCA|RD|CD)$/.test(name)
    if (!trunk && !/^(D[123]|M[123]|RM|RI|RP|RPL3|CP|CI|AM|PRDA|twig)$/.test(name)) continue
    // 末端からの残りの長さで位置と伸び代を決める。元の木の点の間隔には依存しない。
    const next = seededRandom(spec.seed ^ Math.imul(first + 1, 0x74a9cb37))
    let target = 7 + 9 * next()
    let remainingMm = 0
    for (let i = first + count - 2; i >= first + 3; i--) {
      remainingMm += arterialStepMm(tree.base, i + 1)
      if (remainingMm < target) continue
      target = remainingMm + 10 + 10 * next()
      const r = tree.base[i * POINT_STRIDE + 3]!
      if (r < 0.29 || r > (trunk ? 0.95 : 1.1) || next() >= density) continue
      const code = SEGMENT_LABELS[tree.segments[i]!]
      if (code && blocked.has(code)) continue
      if (
        trunk &&
        code !== '8' &&
        code !== '13' &&
        code !== '4AV' &&
        code !== '4PD' &&
        code !== '15'
      )
        continue
      yield { origin: i, remainingMm, next }
    }
  }
}
