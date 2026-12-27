// 本番用の静的成果物を配布前に確認する。外部接続やデプロイは行わない。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { MOBILE_MODELS } from '../apps/web/src/sim/cleaning/mobileModels.ts'

const root = resolve(process.argv[2] ?? 'apps/web/dist')
const read = file => readFileSync(resolve(root, file), 'utf8')
const manifest = JSON.parse(
  read('sw.js')
    .split('\n')[0]
    .replace(/^const _release = /, '')
)
const { version } = manifest
assert.equal(
  version,
  JSON.parse(readFileSync(new URL('../apps/web/package.json', import.meta.url), 'utf8')).version
)
assert.match(read('robots.txt'), /^Allow: \/$/m, '本番用のビルドを指定してください')
assert.match(read('index.html'), /href="\/cleaning\/"/)
assert.match(read('cleaning/index.html'), /CleaningPlay\./)
const ids = Object.keys(JSON.parse(read('cleaning/cases.json')))
assert.equal(ids.length, 100, '清拭機器の素材を取り込んでから再ビルドしてください')
const files = Object.keys(manifest.files)
function checkAsset(name, ext) {
  const file = files.find(
    path => path.startsWith('/_astro/' + name + '.') && path.endsWith('.' + ext)
  )
  assert.ok(file, name + '.' + ext)
  const data = readFileSync(resolve(root, file.slice(1)))
  assert.equal(createHash('sha256').update(data).digest('base64'), manifest.files[file], file)
  return file
}
for (const [i, id] of ids.entries()) {
  const model = checkAsset(id, 'glb')
  const poster = checkAsset(id === 'patient-monitor' ? 'preview' : id, 'webp')
  for (const path of [model, poster]) assert.equal(manifest.onDemand.includes(path), i >= 6, path)
}
for (const id of MOBILE_MODELS) {
  const phone = checkAsset('mobile-' + id, 'glb')
  assert(manifest.onDemand.includes(phone), phone)
}
checkAsset('sim_cleaning_bg', 'wasm')
checkAsset('rushStore', 'js')
console.log(
  '機器清拭マスター v' +
    version +
    '　機器100機種、スマホ版5機種、画像100枚、Wasm、記録、オフライン配布設定 OK'
)
