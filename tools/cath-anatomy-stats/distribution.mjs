// 同じ区域で 2 つの実写資料と 2 つの版を比較する。値が欠ける区域は両版から除く。
import { readFileSync } from 'node:fs'

function _segments(path) {
  const parsed = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  if (!parsed.segments || typeof parsed.segments !== 'object')
    throw new Error('区域の集計がありません')
  return parsed.segments
}

const _real = ['arcade', 'cardiag'].map(name =>
  _segments(new URL('./reference-' + name + '-anatomy.json', import.meta.url))
)
const _models = process.argv.slice(2).map(_segments)
if (_models.length !== 2) throw new Error('変更前と変更後の集計を順に指定してください')
const _sets = [..._real, ..._models]
const _labels = Object.keys(_real[0]).filter(id => _sets.every(s => s[id]))
const _quantiles = ['p25', 'p50', 'p75']
const _mean = xs => xs.reduce((sum, x) => sum + x, 0) / xs.length

console.log('reference,metric,segments,model,quartileMAE,medianMAE,iqrMAE')
for (const [index, reference] of _real.entries()) {
  for (const key of ['tortuosity', 'lengthWidths', 'lengthMm', 'widthMm']) {
    const ids = _labels.filter(id =>
      [reference, ..._models].every(s => _quantiles.every(q => Number.isFinite(s[id][key]?.[q])))
    )
    if (!ids.length) continue
    for (const [version, model] of _models.entries()) {
      const errors = ids.map(id => {
        const [low, mid, high] = _quantiles.map(q => model[id][key][q] - reference[id][key][q])
        return [_mean([low, mid, high].map(Math.abs)), Math.abs(mid), Math.abs(high - low)]
      })
      const metrics = [0, 1, 2].map(i => _mean(errors.map(row => row[i])).toFixed(5))
      console.log(
        [
          index ? 'CARDIAG' : 'ARCADE',
          key,
          ids.length,
          version ? 'after' : 'before',
          ...metrics
        ].join(',')
      )
    }
  }
}
