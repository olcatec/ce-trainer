// npm run cleaning:mobile の後に、表示用の全個体を通常の外形生成器に通して比較する。
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { MOBILE_MODELS } from '../../apps/web/src/sim/cleaning/mobileModels.ts'
import { bakeSurfaces } from '../../scripts/cleaning-surfaces.mjs'

const source = resolve('apps/web/src/sim/cleaning/models')
const standard = await bakeSurfaces(source, MOBILE_MODELS)
const phone = await bakeSurfaces(resolve(source, 'mobile'), MOBILE_MODELS, 'mobile-')
for (const id of MOBILE_MODELS) {
  const original = statSync(resolve(source, id + '.glb')).size
  const mobile = statSync(resolve(source, 'mobile/mobile-' + id + '.glb')).size
  assert(mobile < original, id)
  console.log(id, original, '→', mobile, 'bytes')
}

function _cells(face) {
  const data = Buffer.from(face.runs, 'base64')
  const cells = []
  for (let i = 0; i < data.length; i += 2) {
    cells.push(...Array(data[i]).fill(data[i + 1] !== 0))
  }
  return cells
}

// 判定には標準版のデータを使い続ける。体温計の混入、部品の脱落、外装の大きな穴を検出。
for (const [key, model] of Object.entries(standard)) {
  const variant = phone[key]
  for (const field of ['center', 'size']) {
    model[field].forEach((value, i) => {
      assert(Math.abs(value - variant[field][i]) <= 0.1, key + ' ' + field)
    })
  }
  for (const [i, face] of model.faces.entries()) {
    const other = variant.faces[i]
    assert.deepEqual([other.w, other.h], [face.w, face.h], key)
    const cells = _cells(other)
    const diff = _cells(face).filter((filled, j) => filled !== cells[j]).length
    assert(diff <= face.count * 0.08, key + ' face ' + i + ' ' + diff + '/' + face.count)
  }
}
