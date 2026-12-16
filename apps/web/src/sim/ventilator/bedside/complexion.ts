import { Color, type Mesh } from 'three'

const _LIPS = [0xffffff, 0xa4afe6, 0x697bea] as const

/** 陰影を焼き込んだ頂点色を保存し、口唇と指先だけを強く変える。 */
export function complexion(mesh: Mesh) {
  const p = mesh.geometry.getAttribute('position')
  const color = mesh.geometry.getAttribute('color')
  const affected: { index: number; value: Color; weight: number }[] = []
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i)
    const weight =
      mesh.name === 'Face'
        ? z < 0.077
          ? 0
          : 1 - (p.getX(i) / 0.024) ** 2 - ((p.getY(i) + 0.053) / 0.015) ** 2
        : (z - 0.534) / 0.055
    if (weight > 0)
      affected.push({
        index: i,
        value: new Color().fromBufferAttribute(color, i),
        weight: Math.min(1, weight)
      })
  }
  let last = 0
  return (level: number) => {
    if (level === last) return
    last = level
    const tone = new Color(_LIPS[level] ?? _LIPS[0])
    const c = new Color()
    for (const { index, value, weight } of affected) {
      c.setHex(0xffffff).lerp(tone, weight).multiply(value)
      color.setXYZ(index, c.r, c.g, c.b)
    }
    color.needsUpdate = true
  }
}
