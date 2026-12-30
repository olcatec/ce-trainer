// npm run cleaning:mobile の後に、表示用の全個体を通常の外形生成器に通して比較する。
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { modelNames } from '../../scripts/cleaning-mobile.mjs'
import { compareModels } from '../../scripts/cleaning-mobile-quality.mjs'
import { bakeSurfaces } from '../../scripts/cleaning-surfaces.mjs'

const source = resolve('apps/web/src/sim/cleaning/models')
const ids = await modelNames()
const standard = await bakeSurfaces(source, ids)
const phone = await bakeSurfaces(resolve(source, 'mobile'), ids, 'mobile-')
assert.equal(Object.keys(phone).length, 107)
assert.deepEqual(Object.keys(phone), Object.keys(standard))
for (const id of ids) {
  const original = statSync(resolve(source, id + '.glb')).size
  const mobile = statSync(resolve(source, 'mobile/mobile-' + id + '.glb')).size
  assert(mobile < original, id)
  console.log(id, original, '→', mobile, 'bytes')
}

assert.deepEqual([...compareModels(ids, standard, phone).values()], [])
console.log('100機種・107個体の5方向の外形とファイルサイズ OK')
