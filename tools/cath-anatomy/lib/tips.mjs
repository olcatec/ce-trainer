/**
 * 肺の血管の部品ごとの末端(肺紋理の細い枝を伸ばす根)。
 * 肺門は、左右それぞれで、血管の高さの中央 ±40 mm のうち、正中にいちばん近い 2 % の頂点の平均にする
 * (肺尖の血管も正中に寄るので、高さを絞る)。部品の末端は、その肺門からいちばん遠い頂点
 */
/** @param {number[][][]} parts 部品ごとの頂点(位置合わせ後) @param {number} midlineX */
export function vesselTips(parts, midlineX) {
  const side = part => Math.sign(part.reduce((s, p) => s + p[0], 0) / part.length - midlineX)
  const hilum = {}
  for (const sign of [-1, 1]) {
    const all = parts.filter(part => side(part) === sign).flat()
    const heights = all.map(p => p[2]).sort((a, b) => a - b)
    const middle = heights[heights.length >> 1]
    const points = all.filter(p => Math.abs(p[2] - middle) < 40)
    points.sort((a, b) => Math.abs(a[0] - midlineX) - Math.abs(b[0] - midlineX))
    const near = points.slice(0, Math.max(1, Math.round(points.length * 0.02)))
    hilum[sign] = [0, 1, 2].map(k => near.reduce((s, p) => s + p[k], 0) / near.length)
  }
  const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  const round = v => Math.round(v * 10) / 10
  return {
    hilum: Object.fromEntries(Object.entries(hilum).map(([k, v]) => [k, v.map(round)])),
    tips: parts.map(part => {
      const h = hilum[side(part)]
      return part.reduce((best, p) => (distance(p, h) > distance(best, h) ? p : best)).map(round)
    })
  }
}
