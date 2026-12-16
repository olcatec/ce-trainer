// シナリオ(YAML)を検査し、画面が読む JSON と一覧を作る。
// 出力: apps/web/public/scenarios/{sim}/{id}@{version}.{中身のハッシュの先頭 12 字}.json と index.json。
// 人工呼吸器は、リプレイの模範の操作も {sim}/model/{id}.{ハッシュ}.json に書き出す(結果の画面の「模範の操作の後の波形」)
import Ajv from 'ajv'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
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

/** 模範の操作を書き出す sim(結果の画面で、模範の操作の後の波形を描く) */
const MODEL_SIMS = ['ventilator']
/** 結果の画面の波形を変えない操作(答え・問いを出す・終える)。模範の操作からは外す */
const _NOT_WAVE_COMMANDS = new Set(['answer_findings', 'answer_question', 'ask_question', 'finish'])

/**
 * リプレイ(scenarios/{sim}/replays/{id}.yaml)の模範の run(症例は model・基礎の課題は correct)から、
 * 波形に関わる操作だけを残す。模範の run が無ければ null
 */
export function modelRun(replay) {
  const run = replay?.runs?.find(item => item.name === 'model' || item.name === 'correct')
  if (!run) return null
  const commands = (run.commands ?? []).filter(item => !_NOT_WAVE_COMMANDS.has(item.command?.type))
  return { seed: run.seed, end_ms: run.end_ms, commands }
}

async function _listSims() {
  const entries = await readdir(SRC, { withFileTypes: true })
  return entries.filter(e => e.isDirectory() && e.name !== 'schema').map(e => e.name)
}

/**
 * 書き出す sim。本番のビルド(PUBLIC_DEPLOY_ENV=production)では、監修の前の sim(scenarios/unreviewed.json)を外す
 * (症例の JSON も index.json の行も作らない)。テスト系・手元のビルドはすべて書き出す
 */
export function simsToPublish(sims, deployEnv, unreviewed) {
  if (deployEnv !== 'production') return sims
  return sims.filter(sim => !unreviewed.includes(sim))
}

async function _loadUnreviewed() {
  const { sims } = JSON.parse(await readFile(join(SRC, 'unreviewed.json'), 'utf8'))
  return sims
}

/**
 * 出題範囲の項目の一覧(scenarios/{sim}/exam-topics.json)を読む。無い sim は null。
 * 症例と基礎の課題の exam_topics は、この一覧の id でなければならない。
 */
async function _loadExamTopics(sim) {
  const path = join(SRC, sim, 'exam-topics.json')
  if (!existsSync(path)) return null
  const { topics } = JSON.parse(await readFile(path, 'utf8'))
  return new Map(topics.map(topic => [topic.id, topic]))
}

/** 症例の exam_topics が一覧にあるかを確かめる */
export function checkExamTopics(scenario, topics, label) {
  const tags = scenario.exam_topics ?? []
  if (tags.length > 0 && !topics)
    throw new Error(`${label}: exam_topics があるのに出題範囲の項目の一覧がありません`)
  for (const tag of tags) {
    const topic = topics.get(tag)
    if (!topic)
      throw new Error(`${label}: exam_topics の「${tag}」が出題範囲の項目の一覧にありません`)
    if (topic.simulatable === 'no')
      throw new Error(`${label}: 「${tag}」は動かして確かめられない項目です(印 no)`)
  }
  if (new Set(tags).size !== tags.length)
    throw new Error(`${label}: exam_topics に同じ id が重なっています`)
}

/** 動かして確かめられる項目(印 yes)のうち、症例にも課題にも付いていないものを返す */
export function uncoveredTopics(scenarios, topics) {
  if (!topics) return []
  const used = new Set(scenarios.flatMap(scenario => scenario.exam_topics ?? []))
  return [...topics.values()]
    .filter(topic => topic.simulatable === 'yes' && !used.has(topic.id))
    .map(topic => topic.id)
}

async function _buildSim(sim, ajv) {
  const files = (await readdir(join(SRC, sim))).filter(f => f.endsWith('.yaml')).sort()
  // 症例がまだ無い sim(作っている途中)は飛ばす
  if (files.length === 0) return []
  const schema = JSON.parse(await readFile(join(SRC, 'schema', `${sim}.schema.json`), 'utf8'))
  const validate = ajv.compile(schema)
  const topics = await _loadExamTopics(sim)
  const parsed = []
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
    checkExamTopics(scenario, topics, `${sim}/${file}`)
    parsed.push(scenario)
    const json = canonicalJson(scenario)
    const sha256 = createHash('sha256').update(json).digest('hex')
    // ファイル名に中身のハッシュを入れる(1 年キャッシュして immutable で配るので、中身が変われば URL も変える。
    // 版を上げずに中身を直したとき、古いブラウザのキャッシュが新しいコアに読まれて止まった。2026-12-11)
    const path = `${sim}/${scenario.id}@${scenario.version}.${sha256.slice(0, 12)}.json`
    await mkdir(join(OUT, sim), { recursive: true })
    await writeFile(join(OUT, path), json)
    // 一覧には症例の内容(診断・解説・出題範囲のタグ)を入れない。「症例を選ぶ」の一覧や試験の範囲での絞り込みは、
    // ビルドのときにページが症例の JSON から読む(apps/web/src/scenarios/buildIndex.ts の readCaseSummaries と同じ形)
    const entry = { sim, id: scenario.id, version: scenario.version, sha256, path }
    const replayFile = join(SRC, sim, 'replays', file)
    if (MODEL_SIMS.includes(sim) && existsSync(replayFile)) {
      const model = modelRun(parse(await readFile(replayFile, 'utf8')))
      if (model) {
        const modelJson = canonicalJson(model)
        const modelHash = createHash('sha256').update(modelJson).digest('hex').slice(0, 12)
        entry.model = `${sim}/model/${scenario.id}.${modelHash}.json`
        await mkdir(join(OUT, sim, 'model'), { recursive: true })
        await writeFile(join(OUT, entry.model), modelJson)
      }
    }
    built.push(entry)
  }
  const uncovered = uncoveredTopics(parsed, topics)
  if (uncovered.length > 0) {
    console.log(
      `${sim}: 症例にも課題にも付いていない、動かして確かめられる出題範囲の項目 ${uncovered.length} 個: ${uncovered.join(', ')}`
    )
  }
  return built
}

async function main() {
  const ajv = new Ajv({ allErrors: true })
  await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  const scenarios = []
  const all = await _listSims()
  const sims = simsToPublish(all, process.env.PUBLIC_DEPLOY_ENV, await _loadUnreviewed())
  const skipped = all.filter(sim => !sims.includes(sim))
  if (skipped.length > 0) {
    console.log(`本番のビルドなので、監修の前の sim を書き出しません: ${skipped.join(', ')}`)
  }
  for (const sim of sims) scenarios.push(...(await _buildSim(sim, ajv)))
  await writeFile(join(OUT, 'index.json'), `${JSON.stringify({ format: 1, scenarios }, null, 2)}\n`)
  console.log(`シナリオ ${scenarios.length} 本を検査して書き出しました`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message)
    process.exit(1)
  })
}
