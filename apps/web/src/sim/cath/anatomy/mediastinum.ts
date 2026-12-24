/**
 * 縦隔の構造(大血管・気管・食道・奇静脈)を、太さのある管(球を並べたもの)で表す。肺はこの管の所を空けて作る(lungs.ts)。
 * 管は軟部と同じ減弱なので、描くのは「肺の空気が無い所」だけ。縦隔の幅と左右の輪郭(右の上大静脈・左の大動脈弓と
 * 肺動脈・下行大動脈の線)は、この管の形で決まる。
 * 太さは成人の CT の目安(上大静脈 20 mm・肺動脈幹 26 mm・左右の肺動脈 18〜20 mm・食道 18 mm・奇静脈 8 mm)に、
 * まわりの脂肪と壁の余白(tubes.ts)を足す。大動脈は仮の大動脈(spike/testAorta.ts)の値。
 * 位置は、大動脈・気管(BodyParts3D)・胸椎の前の面(BodyParts3D)から決める。肺動脈・上大静脈・腕頭静脈・奇静脈は、
 * 解剖の教科書の位置関係から置いた目安(患者ごとの計測ではない)
 */
import type { AortaSpec, Vec3 } from '../aortaCore'
import { frontAt, same, slicedTube, tubeBalls, type Ball, type Tube } from './tubes'

export type { Ball }

/** 大動脈: 弁輪 → 洞 → 上行 → 弓 → 下行 */
function _aorta(spec: AortaSpec): Tube {
  const [ax, ay, az] = spec.annulus
  const [dx, dy, dz] = spec.axis
  const h = spec.sinus_height_mm
  const points: Vec3[] = [[ax, ay, az], [ax + dx * h, ay + dy * h, az + dz * h], ...spec.centerline]
  const radius = [
    spec.sinus_radius_mm,
    spec.stj_radius_mm,
    ...spec.centerline.map((_, k) =>
      k <= spec.arch_start
        ? spec.ascending_radius_mm
        : k <= spec.arch_end
          ? spec.arch_radius_mm
          : spec.descending_radius_mm
    )
  ]
  return { points, radius }
}

/**
 * 縦隔の構造の球の一覧(患者の座標・mm)。
 * airway・spine は気管と胸椎の頂点(x, y, z の並び)、midlineX は胸椎の中心の X
 */
export function mediastinumBalls(
  aorta: AortaSpec,
  airway: ArrayLike<number>,
  spine: ArrayLike<number>,
  midlineX: number
): Ball[] {
  const out: Ball[] = []
  const aortaTube = _aorta(aorta)
  tubeBalls(aortaTube, out)
  // 弓から出る枝: 腕頭動脈・左鎖骨下動脈(仮の大動脈の値)と、その間の左総頸動脈
  tubeBalls({ points: aorta.brachiocephalic, radius: same(aorta.brachiocephalic.length, 6.5) }, out)
  tubeBalls({ points: aorta.left_subclavian, radius: same(aorta.left_subclavian.length, 5) }, out)
  const b0 = aorta.brachiocephalic[0]!
  const s0 = aorta.left_subclavian[0]!
  const archTop: Vec3 = [(b0[0] + s0[0]) / 2, (b0[1] + s0[1]) / 2, (b0[2] + s0[2]) / 2 + 6]
  tubeBalls(
    {
      points: [
        archTop,
        [archTop[0] + 2, archTop[1] - 6, archTop[2] + 40],
        [archTop[0], archTop[1] - 10, archTop[2] + 90]
      ],
      radius: [4, 4, 4]
    },
    out
  )
  const trachea = slicedTube(airway)
  tubeBalls(trachea, out)
  // 上大静脈: 上行大動脈の右(−X)の外。右心房の上から、腕頭静脈の合流まで
  const ascending = aorta.centerline[0]!
  const svcX = ascending[0] - aorta.ascending_radius_mm - 12
  const svcY = ascending[1] + 6
  const svc: Vec3[] = [
    [svcX + 2, svcY, ascending[2] - 25],
    [svcX, svcY, ascending[2] + 25],
    [svcX + 3, svcY - 2, ascending[2] + 70]
  ]
  tubeBalls({ points: svc, radius: [10, 10, 10] }, out)
  // 腕頭静脈: 右は上から、左は大動脈弓の枝の前を横切って
  const top = svc[2]!
  tubeBalls({ points: [[top[0] - 10, top[1] - 4, top[2] + 40], top], radius: [7, 7] }, out)
  tubeBalls(
    {
      points: [
        [midlineX + 75, top[1] - 18, top[2] + 25],
        [midlineX + 10, top[1] - 22, top[2] + 10],
        top
      ],
      radius: [6, 6, 7]
    },
    out
  )
  // 肺動脈: 肺動脈弁(大動脈弁の左・前・上)→ 弓の下で分かれる → 左右の肺門
  const [ax, ay, az] = aorta.annulus
  const valve: Vec3 = [ax + 18, ay - 26, az + 16]
  const fork: Vec3 = [ax + 20, ay + 6, az + 48]
  tubeBalls({ points: [valve, fork], radius: [13, 13] }, out)
  tubeBalls(
    {
      points: [
        fork,
        [midlineX + 45, fork[1] + 20, fork[2] + 8],
        [midlineX + 70, fork[1] + 28, fork[2] - 4],
        [midlineX + 82, fork[1] + 30, fork[2] - 22]
      ],
      radius: [10, 10, 8, 6]
    },
    out
  )
  tubeBalls(
    {
      points: [
        fork,
        [svcX + 8, fork[1] + 10, fork[2] - 4],
        [midlineX - 70, fork[1] + 12, fork[2] - 8],
        [midlineX - 82, fork[1] + 14, fork[2] - 24]
      ],
      radius: [10, 10, 8, 6]
    },
    out
  )
  // 食道: 胸椎の前の面のすぐ前、真ん中のやや左。上は気管の後ろ、下は左へ寄って横隔膜へ
  const esophagus: Vec3[] = []
  const trachTop = trachea.points.at(-1)?.[2] ?? 150
  for (let z = -120; z <= trachTop + 20; z += 10) {
    const front = frontAt(spine, midlineX, z)
    if (front === null) continue
    const left = z < 0 ? 4 - z * 0.12 : 4
    esophagus.push([midlineX + left, front - 9, z])
  }
  tubeBalls({ points: esophagus, radius: same(esophagus.length, 9) }, out)
  // 奇静脈: 胸椎の右前を上り、右の気管支の上で前へ曲がって上大静脈の後ろへ入る
  const azygos: Vec3[] = []
  const arch = (trachea.points[0]?.[2] ?? ascending[2]) + 15
  for (let z = -120; z <= arch; z += 20) {
    const front = frontAt(spine, midlineX, z)
    if (front !== null) azygos.push([midlineX - 16, front + 4, z])
  }
  azygos.push([svcX + 4, svcY + 14, arch + 6], [svcX, svcY + 4, arch])
  tubeBalls({ points: azygos, radius: same(azygos.length, 4) }, out)
  return out
}
