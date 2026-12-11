// シナリオ(YAML)を検査し、画面が読む JSON と一覧を作る。
// 出力: apps/web/public/scenarios/{sim}/{id}@{version}.{中身のハッシュの先頭 12 字}.json と index.json
import Ajv from 'ajv'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'scenarios')
const OUT = join(ROOT, 'apps', 'web', 'public', 'scenarios')

/** キーを並べ替えた JSON(同じ内容なら同じ文字列・同じハッシュになる) */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

async function _listSims() {
  const entries = await readdir(SRC, { withFileTypes: true })
  return entries.filter(e => e.isDirectory() && e.name !== 'schema').map(e => e.name)
}

async function _buildSim(sim, ajv) {
  const schema = JSON.parse(await readFile(join(SRC, 'schema', `${sim}.schema.json`), 'utf8'))
  const validate = ajv.compile(schema)
  const files = (await readdir(join(SRC, sim))).filter(f => f.endsWith('.yaml')).sort()
  const built = []
  for (const file of files) {
    const scenario = parse(await readFile(join(SRC, sim, file), 'utf8'))
    if (!validate(scenario)) {
      const detail = ajv.errorsText(validate.errors, { separator: '\n  ' })
      throw new Error(`${sim}/${file} がスキーマに合いません:\n  ${detail}`)
    }
    if (`${scenario.id}.yaml` !== file) {
      throw new Error(`${sim}/${file}: ファイル名は id(${scenario.id})と同じにしてください`)
    }
    const json = canonicalJson(scenario)
    const sha256 = createHash('sha256').update(json).digest('hex')
    // ファイル名に中身のハッシュを入れる(1 年キャッシュして immutable で配るので、中身が変われば URL も変える。
    // 版を上げずに中身を直したとき、古いブラウザのキャッシュが新しいコアに読まれて止まった。2026-12-11)
    const path = `${sim}/${scenario.id}@${scenario.version}.${sha256.slice(0, 12)}.json`
    await mkdir(join(OUT, sim), { recursive: true })
    await writeFile(join(OUT, path), json)
    // 一覧には症例の内容(診断・解説)を入れない
    built.push({ sim, id: scenario.id, version: scenario.version, sha256, path })
  }
  return built
}

async function main() {
  const ajv = new Ajv({ allErrors: true })
  await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  const scenarios = []
  for (const sim of await _listSims()) scenarios.push(...(await _buildSim(sim, ajv)))
  await writeFile(join(OUT, 'index.json'), `${JSON.stringify({ format: 1, scenarios }, null, 2)}\n`)
  console.log(`シナリオ ${scenarios.length} 本を検査して書き出しました`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message)
    process.exit(1)
  })
}
