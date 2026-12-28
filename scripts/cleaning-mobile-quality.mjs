// 標準版と同じ外装抽出・投影を行い、表示用GLBだけを再調整する。採点用の外形は変更しない。
import { UNITS, modelKey } from '../apps/web/src/sim/cleaning/units.ts'

function _cells(face) {
  const data = Buffer.from(face.runs, 'base64')
  const cells = []
  for (let i = 0; i < data.length; i += 2) {
    cells.push(...Array(data[i]).fill(data[i + 1] !== 0))
  }
  return cells
}

function _difference(model, variant) {
  if (!variant) return '個体なし'
  // 外形データは0.01 mm刻み。境界の丸め誤差を避けるため整数単位で比較。
  for (const field of ['center', 'size']) {
    if (
      model[field].some((value, i) => Math.round(Math.abs(value - variant[field][i]) * 100) > 10)
    ) {
      return field + ' のずれが0.1 mm超'
    }
  }
  for (const [i, face] of model.faces.entries()) {
    const other = variant.faces[i]
    if (!other || other.w !== face.w || other.h !== face.h) return '面' + i + ' の格子が不一致'
    const cells = _cells(other)
    const diff = _cells(face).filter((filled, j) => filled !== cells[j]).length
    if (diff > face.count * 0.08)
      return '面' + i + ' の外装の差が8%超 (' + diff + '/' + face.count + ')'
  }
}

export function compareModels(ids, standard, phone) {
  const mismatches = new Map()
  for (const id of ids) {
    for (let unit = 0; unit < (UNITS[id]?.length ?? 1); unit++) {
      const key = modelKey(id, unit)
      const reason = _difference(standard[key], phone[key])
      if (reason) mismatches.set(id, key + ' ' + reason)
    }
  }
  return mismatches
}
