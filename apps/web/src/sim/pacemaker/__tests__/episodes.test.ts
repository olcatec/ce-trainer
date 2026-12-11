import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCore, PacemakerEngine } from '../engine'
import { averageRates, findOnset, recordingRequest, runRecording } from '../episodes'
import { parseScenarioDoc } from '../scenarioDoc'

const _read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)))
/** 症例のいまの版の JSON(公開後に直した症例は版が上がる) */
const _scenarioDir = fileURLToPath(
  new URL('../../../../public/scenarios/pacemaker/', import.meta.url)
)
const _scenario = (id: string) => {
  const name = readdirSync(_scenarioDir).find(file => file.startsWith(`${id}@`))
  if (!name) throw new Error(`${id} がありません`)
  return readFileSync(`${_scenarioDir}${name}`, 'utf8')
}

/** その症例の index 番目のエピソードを記録し、検出と検出の後の平均レートを返す */
function _record(id: string, index: number) {
  const json = _scenario(id)
  const episode = parseScenarioDoc(json).history?.episodes[index]
  if (!episode) throw new Error(`${id} のエピソード ${index} がありません`)
  const request = recordingRequest(episode, index)
  const engine = new PacemakerEngine(json, request.seed)
  const { samples, events } = runRecording(engine, request)
  engine.free()
  const onset = findOnset(episode, events)
  return {
    episode,
    samples,
    events,
    onset,
    after: averageRates(events, onset),
    before: averageRates(events, Math.max(0, onset - 4000))
  }
}

beforeAll(() => {
  loadCore(_read('../../../wasm/sim-pacemaker/sim_pacemaker_bg.wasm'))
})

describe('エピソードの保存波形', () => {
  it('洞不全の発作性心房細動: 検出の後に心房のレートが上がり、モードスイッチに入る', () => {
    const r = _record('pm-002', 0)
    expect(r.samples.length).toBe(24_000 * 3)
    // 記録の心房レート(188 /分)に近い
    expect(r.after.a ?? 0).toBeGreaterThan(170)
    expect(r.after.a ?? 0).toBeLessThan(210)
    expect(r.events.some(e => e.type === 'mode_switch' && e.active && e.tick > r.onset)).toBe(true)
    expect(r.events.some(e => e.type === 'mode_switch' && e.tick < r.onset)).toBe(false)
  })

  it('完全房室ブロックの心室の高いレート: 検出の後に心室がおよそ 176 /分になり、6 秒で止まる', () => {
    const r = _record('pm-003', 0)
    expect(r.after.v ?? 0).toBeGreaterThan(160)
    expect(r.after.v ?? 0).toBeLessThan(190)
    const late = averageRates(r.events, 15_000)
    expect(late.v ?? 0).toBeLessThan(100)
  })

  it('遠隔 R 波: 洞調律のまま、記録の中にモードスイッチがあり、そこを検出とする', () => {
    const r = _record('pm-015', 0)
    expect(r.events.some(e => e.type === 'mode_switch' && e.active && e.tick === r.onset)).toBe(
      true
    )
  })

  it('PMT: 心室の速い拍が続いたところを検出とし、およそ上限レートになる', () => {
    const r = _record('pm-016', 0)
    expect(r.after.v ?? 0).toBeGreaterThan(110)
  })

  it('心房頻拍: 検出の前は洞調律、後は心房のレートが上がる', () => {
    const r = _record('pm-019', 0)
    expect(r.before.a ?? 0).toBeLessThan(100)
    expect(r.after.a ?? 0).toBeGreaterThan(160)
  })

  it('同じエピソードは毎回同じ波形になる', () => {
    const a = _record('pm-007', 0)
    const b = _record('pm-007', 0)
    expect(a.events).toEqual(b.events)
  })
})
