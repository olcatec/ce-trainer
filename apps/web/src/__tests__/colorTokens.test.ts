import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 主色は styles/global.css の 1 か所で決める(2026-12-23 オーナー依頼: 色を今後一括で変えられるように)。
 * ページは brand-*、シミュレータの中は sim-*。teal-*・blue-* のクラスを直に書くと、global.css を変えても色が変わらない
 */
const SRC = join(__dirname, '..')
const DIRECT = new RegExp(
  [
    // クラス(bg-teal-700・hover:text-blue-50 など)
    String.raw`(?<![\w-])(?:[a-z0-9-]+:)*(?:[a-z]+-)+(?:teal|blue)-\d{2,3}\b`,
    // CSS の変数(var(--color-teal-500))
    String.raw`--color-(?:teal|blue)-\d{2,3}\b`,
    // クラスを組み立てる文字列('teal-500')
    String.raw`['"\`](?:teal|blue)-\d{2,3}['"\`]`
  ].join('|'),
  'g'
)

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory())
      return entry.name === '__tests__' || entry.name === 'wasm' ? [] : sources(path)
    return /\.(vue|astro|ts|tsx|js|mjs|css)$/.test(entry.name) ? [path] : []
  })
}

describe('主色のクラス', () => {
  it('teal-*・blue-* を直に書かず、brand-*(ページ)か sim-*(シミュレータの中)を使う', () => {
    const found = sources(SRC).flatMap(path =>
      [...readFileSync(path, 'utf8').matchAll(DIRECT)].map(
        match => `${relative(SRC, path)}: ${match[0]}`
      )
    )
    expect(found).toEqual([])
  })

  it('brand-* と sim-* は global.css に 50〜950 がそろっている', () => {
    const css = readFileSync(join(SRC, 'styles/global.css'), 'utf8')
    for (const name of ['brand', 'sim'])
      for (const step of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950])
        expect(css, `${name}-${step}`).toContain(`--color-${name}-${step}:`)
  })
})
