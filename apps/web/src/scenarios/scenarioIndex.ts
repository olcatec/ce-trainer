/**
 * ビルドで作るシナリオの一覧(scripts/build-scenarios.mjs の出力)を読む。
 * 一覧には症例の内容(診断・課題)を入れない。利用者が波形から見分けるため。
 */
export interface ScenarioEntry {
  sim: string
  id: string
  version: number
  sha256: string
  path: string
  /** 模範の操作の JSON(人工呼吸器だけ。結果の画面の「模範の操作の後の波形」に使う) */
  model?: string
}

const _STRING_FIELDS = ['sim', 'id', 'sha256', 'path'] as const

function _isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function _parseEntry(value: unknown): ScenarioEntry {
  if (!_isRecord(value)) throw new Error('シナリオの一覧の形が違います')
  for (const field of _STRING_FIELDS) {
    if (typeof value[field] !== 'string' || value[field] === '') {
      throw new Error(`シナリオの一覧に ${field} がありません`)
    }
  }
  if (!Number.isInteger(value.version) || (value.version as number) < 1) {
    throw new Error('シナリオの版が正しくありません')
  }
  if (value.model !== undefined && (typeof value.model !== 'string' || value.model === '')) {
    throw new Error('シナリオの一覧の model の形が違います')
  }
  return value as unknown as ScenarioEntry
}

/** 形を確かめて一覧にする。形が違えば例外 */
export function parseScenarioIndex(data: unknown): ScenarioEntry[] {
  if (!_isRecord(data) || data.format !== 1 || !Array.isArray(data.scenarios)) {
    throw new Error('シナリオの一覧の形が違います')
  }
  return data.scenarios.map(_parseEntry)
}

export async function loadScenarioIndex(sim: string): Promise<ScenarioEntry[]> {
  const response = await fetch('/scenarios/index.json')
  if (!response.ok) throw new Error(`シナリオの一覧を読めません(${response.status})`)
  const all = parseScenarioIndex(await response.json())
  return all.filter(entry => entry.sim === sim)
}

/** シナリオの本体(JSON の文字列)を読む。コアへはこの文字列をそのまま渡す。 */
export async function loadScenarioJson(entry: ScenarioEntry): Promise<string> {
  const response = await fetch(`/scenarios/${entry.path}`)
  if (!response.ok) throw new Error(`シナリオを読めません(${response.status})`)
  return response.text()
}
