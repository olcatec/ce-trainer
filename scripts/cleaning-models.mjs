// MANAMEDの標準版から配布用モデルを手元に用意する。元の作業ツリーには書き込まない。
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { format } from 'prettier'
import { buildMobileModels } from './cleaning-mobile.mjs'
import { bakeSurfaces } from './cleaning-surfaces.mjs'
import { compactModel, compactPoster } from './cleaning-textures.mjs'
import { join } from 'node:path'

const source = process.argv[2] ?? process.env.MANAMED_DEVICES
if (!source) throw new Error('MANAMEDの apps/ce/src/assets/devices フォルダーを指定してください')
const out = new URL('../apps/web/src/sim/cleaning/models/', import.meta.url)
const originals = [
  'patient-monitor',
  'infusion-pump',
  'defibrillator',
  'dialysis-console',
  'temporary-pacemaker',
  'pulse-oximeter'
]
// 植込み機器、回路単体、細径スコープ、消火・通話設備などは外装清拭の対象外。
const excluded = new Set([
  'pacemaker',
  'implantable-cardiac-monitor',
  'implantable-lvad',
  'dialyzer',
  'oxygenator',
  'plasma-separator',
  'hemoconcentrator',
  'swan-ganz-catheter',
  'venous-reservoir',
  'bronchoscope',
  'cholangioscope',
  'stethoscope',
  'hyperbaric-intercom',
  'hyperbaric-fire-safety'
])
const guide = await readFile(join(source, '../../lib/guideEquipment.ts'), 'utf8')
const catalog = JSON.parse(
  await readFile(join(source, '../../data/guide-equipment-models.json'), 'utf8')
)
for (const [, slug, name] of guide.matchAll(
  /slug: '([a-z0-9-]+)',\s+name: '([^']+)',\s+fieldSlug:/g
))
  catalog.push({ slug, name })
const entries = catalog.filter(({ slug }) => !originals.includes(slug) && !excluded.has(slug))
if (entries.length !== 94 || new Set(entries.map(e => e.slug)).size !== 94)
  throw Error('機器一覧を確認してください ' + entries.length)
for (const { slug, name } of entries)
  if (!/^[a-z0-9-]+$/.test(slug) || !name || typeof name !== 'string') throw Error(slug)
const names = originals.concat(entries.map(e => e.slug))
const assets = await Promise.all(
  names.map(async name => {
    const bytes = await readFile(join(source, name + '.glb'))
    if (
      bytes.toString('ascii', 0, 4) !== 'glTF' ||
      bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length
    )
      throw new Error(name)
    const model = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
    if (
      !model.nodes.some(node => node.name === 'device') ||
      [...model.buffers, ...(model.images ?? [])].some(asset => asset.uri)
    )
      throw new Error(name)
    return bytes
  })
)
const table = await bakeSurfaces(source, names.slice(originals.length))
await mkdir(out, { recursive: true })
await writeFile(new URL('surfaces.json', out), JSON.stringify(table))
const lines = entries.map(e => "  '" + e.slug + "': '" + e.name.replaceAll("'", "\\'") + "'")
await writeFile(
  new URL('../catalog.ts', out),
  await format(
    '// scripts/cleaning-models.mjs が MANAMED の機器一覧から生成。\nexport const NEW_NAMES = {\n' +
      lines.join(',\n') +
      '\n} as const\n',
    { parser: 'typescript', semi: false, singleQuote: true, trailingComma: 'none', printWidth: 96 }
  )
)
for (const [i, name] of names.entries()) {
  const poster = await readFile(
    join(source, '../../../public/images/guide-equipment', name, 'poster.webp')
  )
  const thumb = name === 'patient-monitor' ? 'preview' : name
  await writeFile(new URL(thumb + '.webp', out), await compactPoster(poster, thumb === 'preview'))
  await writeFile(new URL(name + '.glb', out), await compactModel(assets[i]))
}
await buildMobileModels(names, table)
