// 本番以外(テスト系)に配るビルドを検索エンジンに載せない。
// apps/web/dist/spa の robots.txt を「すべて断る」にし、index.html に noindex を入れる。
// 使い方: npm run build の後に node scripts/noindex.mjs
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'dist', 'spa')
const META = '<meta name="robots" content="noindex, nofollow" />'

await writeFile(join(DIST, 'robots.txt'), 'User-agent: *\nDisallow: /\n')
await rm(join(DIST, 'sitemap.xml'), { force: true })

const indexPath = join(DIST, 'index.html')
const html = await readFile(indexPath, 'utf8')
if (!html.includes(META)) {
  if (!html.includes('<head>')) throw new Error('index.html に <head> がありません')
  await writeFile(indexPath, html.replace('<head>', `<head>${META}`))
}
console.log('noindex を入れました:', DIST)
