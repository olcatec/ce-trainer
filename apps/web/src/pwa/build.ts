/** 静的な配布物から教材・画面の一覧を作る。端末や認証によって内容が異なる通信は含めない。 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AstroIntegration } from 'astro'
import ts from 'typescript'
import { NEW_NAMES } from '../sim/cleaning/catalog'
import { version } from '../../package.json'
import { parseScenarioIndex } from '../scenarios/scenarioIndex'

/** 既定はPC用。スマホのWorkerは基本機種の保存対象を軽量版と入れ替える。 */
export function onDemandAsset(path: string): boolean {
  const asset = /^\/_astro\/([\w-]+)\.[\w-]+\.(glb|webp)$/.exec(path)
  if (!asset) return false
  const name = asset[1]!
  return (
    Object.hasOwn(NEW_NAMES, name) ||
    (asset[2] === 'glb' && (name.startsWith('mobile-') || name === 'male' || name === 'female'))
  )
}

/** Firebase Hosting はディレクトリの URL に index.html を返す。 */
export function offlinePath(file: string): string | null {
  const path = '/' + file.replaceAll('\\', '/').replace(/(^|\/)index\.html$/, '$1')
  if (
    /^\/(_astro\/[^/]+\.(js|css|glb|wasm|webp)|icons\/[^/]+\.png|favicon\.svg|manifest\.webmanifest)$/.test(
      path
    )
  )
    return path
  if (/^\/images\/(?!.*\/og-)[\w/-]+\.(jpg|webp|png)$/.test(path)) return path
  if (/^\/scenarios\/(index|(?:cath|pacemaker|ventilator)\/(?:model\/)?[\w.@-]+)\.json$/.test(path))
    return path
  if (
    /^\/(cath|pacemaker|ventilator)\/(cases\.json|(?:cases|random|(?:pm|ca|vt|vd)-\d+)\/)?$/.test(
      path
    )
  )
    return path
  return [
    '/',
    '/cath-quick/',
    '/pacemaker-quick/',
    '/cleaning/',
    '/cleaning/cases.json',
    '/cath/explore/',
    '/pacemaker/explore/',
    '/request/',
    '/about/',
    '/privacy/',
    '/terms/'
  ].includes(path)
    ? path
    : null
}

function _checkLessons(root: string, files: Record<string, string>): void {
  const required = [
    '/',
    '/scenarios/index.json',
    '/manifest.webmanifest',
    '/cath/explore/',
    '/cath-quick/',
    '/pacemaker-quick/',
    '/pacemaker/explore/',
    '/request/',
    '/images/request/owl.webp'
  ]
  const data: unknown = JSON.parse(readFileSync(join(root, 'scenarios/index.json'), 'utf8'))
  for (const entry of parseScenarioIndex(data)) {
    required.push(`/${entry.sim}/${entry.id}/`, `/scenarios/${entry.path}`)
    if (entry.model) required.push(`/scenarios/${entry.model}`)
  }
  for (const url of required) {
    if (!files[url]) throw new Error(`オフライン学習の配布対象にありません: ${url}`)
  }
}

export function offlineLearning(): AstroIntegration {
  return {
    name: 'offline-learning',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const root = fileURLToPath(dir)
        const files: Record<string, string> = {}
        const wasm = new Set<string>()
        for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
          const path = offlinePath(file)
          if (!path) continue
          const data = readFileSync(join(root, file))
          if (path.endsWith('.js')) {
            for (const name of data.toString().match(/sim_[\w.-]+\.wasm/g) ?? []) {
              wasm.add('/_astro/' + name)
            }
          }
          files[path] = createHash('sha256').update(data).digest('base64')
        }
        // Vite がメイン側と Worker 側に同じ WASM を別名で出す場合、参照される方を残す。
        for (const path of Object.keys(files)) {
          if (!path.endsWith('.wasm') || wasm.has(path)) continue
          if ([...wasm].some(other => files[other] === files[path])) delete files[path]
        }
        _checkLessons(root, files)
        const onDemand = Object.keys(files).filter(onDemandAsset)
        // sw.js 自体に一覧を含める。教材だけを更新した場合もブラウザが差分を検出する。
        const source = ['worker', 'recovery', 'activation']
          .map(name => readFileSync(new URL(`./sw/${name}.ts`, import.meta.url), 'utf8'))
          .join('\n')
        const { outputText } = ts.transpileModule(source, {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.None,
            removeComments: true
          }
        })
        // 版番号を据え置いた配布でも、教材や更新処理が変われば別の通知として扱う。
        const id = createHash('sha256')
          .update(JSON.stringify({ version, files, onDemand }))
          .update(outputText)
          .digest('hex')
        writeFileSync(
          join(root, 'sw.js'),
          `const _release = ${JSON.stringify({ id, version, files, onDemand })}\n${outputText}`
        )
        logger.info(`オフライン学習 v${version} (${Object.keys(files).length} ファイル)`)
      }
    }
  }
}
