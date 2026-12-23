/**
 * ロゴ(favicon.svg と icons/*.png)を、ページの主色 brand-700 で作り直す(2026-12-23 オーナー依頼: 色を今後一括で変えられるように)。
 *
 *   npm run build:icons            global.css の --color-brand-700 で作る
 *   npm run build:icons -- --color=#0f766e   色を指定して試す(確かめ用。public は書き換えず、一時フォルダ
 *                                              か --out=<フォルダ> に書く。CSS と食い違うロゴを残さないため)
 *
 * 色は apps/web/src/styles/global.css の --color-brand-700(#rrggbb)だけを見る。
 * PNG は白地の中央に角帽の色の部分を置き、その幅を画像の幅の 80%(192・512)・76%(Apple の 180)・60%(マスク対応の 512)にする
 * (docs/specs/offline-learning.md)。sharp は astro の画像処理で入っているものを使う
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = join(ROOT, 'apps/web/public')
const CSS = join(ROOT, 'apps/web/src/styles/global.css')
const SPECS = [
  { name: 'ce-180', size: 180, ratio: 0.76 },
  { name: 'ce-192', size: 192, ratio: 0.8 },
  { name: 'ce-512', size: 512, ratio: 0.8 },
  { name: 'ce-maskable-512', size: 512, ratio: 0.6 }
]

function brandColor() {
  const arg = process.argv.find(a => a.startsWith('--color='))?.slice('--color='.length)
  if (arg) return arg
  const match = readFileSync(CSS, 'utf8').match(/--color-brand-700:\s*(#[0-9a-fA-F]{6})\s*;/)
  if (!match) throw new Error(`${CSS} に --color-brand-700: #rrggbb; がありません`)
  return match[1]
}

const trial = process.argv.some(a => a.startsWith('--color='))
const color = brandColor().toLowerCase()
if (!/^#[0-9a-f]{6}$/.test(color)) throw new Error(`色は #rrggbb で指定してください: ${color}`)

// 原図: 角帽の色の部分は白い縁取り(stroke)のある path
const svgPath = join(PUBLIC, 'favicon.svg')
const source = readFileSync(svgPath, 'utf8')
const pattern = /(<path fill=")#[0-9a-fA-F]{6}(" stroke=)/
if (!pattern.test(source))
  throw new Error('favicon.svg に角帽の path(fill の後に stroke)がありません')
const svg = source.replace(pattern, `$1${color}$2`)
const outDir = trial
  ? (process.argv.find(a => a.startsWith('--out='))?.slice('--out='.length) ??
    join(tmpdir(), `ce-trainer-icons-${color.slice(1)}`))
  : PUBLIC
mkdirSync(join(outDir, 'icons'), { recursive: true })
if (trial || svg !== source) writeFileSync(join(outDir, 'favicon.svg'), svg)

// 色の部分だけを大きく描いて切り出す(白い縁取りは白い地では見えないので外す)
const cap = await sharp(Buffer.from(svg.replace(/ stroke="#fff"/, ' stroke="none"')), {
  density: 600
})
  .resize(2400)
  .trim({ threshold: 0 })
  .png()
  .toBuffer()

for (const { name, size, ratio } of SPECS) {
  const width = Math.round(size * ratio)
  const resized = await sharp(cap).resize({ width }).png().toBuffer()
  const { height } = await sharp(resized).metadata()
  await sharp({ create: { width: size, height: size, channels: 4, background: '#ffffff' } })
    .composite([
      { input: resized, left: Math.round((size - width) / 2), top: Math.round((size - height) / 2) }
    ])
    .flatten({ background: '#ffffff' })
    .png({ palette: true, colors: 64, compressionLevel: 9 })
    .toFile(join(outDir, 'icons', `${name}.png`))
}
console.log(
  `ロゴを ${color} で作りました(${outDir}): favicon.svg・icons/${SPECS.map(s => s.name).join('・')}.png`
)
