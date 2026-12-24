import { readFileSync } from 'node:fs'
const [real, ...ours] = process.argv
  .slice(2)
  .map(f => ({ f, s: JSON.parse(readFileSync(f, 'utf8')).summary }))
const keys = Object.keys(real.s).filter(k => k !== 'noiseByLevel')
const name = f => f.split(/[\\/]/).pop().replace('texture-', '').replace('.json', '')
console.log('metric'.padEnd(15), 'real'.padStart(16), ...ours.map(o => name(o.f).padStart(16)))
for (const k of keys) {
  const f = s => `${s[k].median.toFixed(3)} (${s[k].p25.toFixed(2)}-${s[k].p75.toFixed(2)})`
  console.log(k.padEnd(15), f(real.s).padStart(16), ...ours.map(o => f(o.s).padStart(16)))
}
for (const o of [real, ...ours]) {
  console.log(
    'noise',
    name(o.f).padEnd(10),
    Object.entries(o.s.noiseByLevel)
      .map(([l, v]) => `${l}:${v.median.toFixed(1)}`)
      .join(' ')
  )
}
