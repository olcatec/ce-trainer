// Webと同じ版の判定だけを関数に同梱する。GLB、サムネイルは不要。
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../apps/web/', import.meta.url))
const outDir = fileURLToPath(new URL('../apps/functions/lib/', import.meta.url))
const src = join(root, 'src')
const wasm = join(src, 'wasm/sim-cleaning/sim_cleaning_bg.wasm')
const dest = new URL('../apps/functions/lib/rankEngine.mjs', import.meta.url)
mkdirSync(outDir, { recursive: true })
// 公開ソースだけの環境で通常の関数のビルドを妨げない。以前のエンジンは使い回さない。
writeFileSync(dest, 'export const available = false\n')
if (!existsSync(join(src, 'sim/cleaning/models/surfaces.json'))) {
  if (process.argv.includes('--required')) throw Error('清拭素材が必要です')
  console.warn('清拭素材なし。ランキングは利用できません。')
} else {
  await build({
    root,
    ssr: { noExternal: true },
    configFile: false,
    publicDir: false,
    resolve: { alias: { '@': src } },
    build: {
      ssr: join(src, 'sim/cleaning/rankReplay.ts'),
      outDir,
      emptyOutDir: false,
      rolldownOptions: { output: { entryFileNames: 'rankEngine.mjs', codeSplitting: false } }
    }
  })
  copyFileSync(wasm, join(outDir, 'rank.wasm'))
  const engine = await import(dest.href)
  engine.initialize(readFileSync(wasm))
  console.log('ランキング判定用の107個体とWasmを確認しました')
}
