import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { programmedRequest } from '@/components/pacemaker/quick/useQuickProgram'
import { DIFFICULTY_BY_CASE } from '../caseCategories'
import { channelCount, loadCore, PacemakerEngine } from '../engine'
import { runRecording } from '../episodes'
import { CLIP_MAX_S, CLIP_OVERRIDES, quickClip } from '../quick/clip'
import {
  ACTIONS,
  CHOICE_COUNT,
  NOT_WRONG,
  PHENOMENA,
  QUICK_ANSWERS,
  quickChoices,
  SIMILAR_PHENOMENA,
  type PhenomenonId
} from '../quick/phenomena'
import { PACEMAKER_QUICK_STAR_LABELS, scorePacemakerQuick } from '../quick/score'
import { updatePacemakerCounters } from '../badges'
import { parseScenarioDoc } from '../scenarioDoc'
import type { SimEvent } from '../types'

const _dir = fileURLToPath(new URL('../../../../public/scenarios/pacemaker/', import.meta.url))
const _read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)))
const _scenarios = readdirSync(_dir)
  .filter(name => /^pm-\d+@\d+\.[0-9a-f]+\.json$/.test(name))
  .map(name => ({ id: name.split('@')[0]!, json: readFileSync(`${_dir}${name}`, 'utf8') }))
const _yamlIds = readdirSync(
  fileURLToPath(new URL('../../../../../../scenarios/pacemaker/', import.meta.url))
)
  .filter(name => name.endsWith('.yaml'))
  .map(name => name.replace(/\.yaml$/, ''))

/** 決まった並びの乱数(テストを毎回同じにする) */
function _random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

describe('ペースメーカークイック判定の答えの表', () => {
  it('すべての症例に現象と対処がある', () => {
    expect(_yamlIds.length).toBeGreaterThan(0)
    for (const id of _yamlIds) {
      const answer = QUICK_ANSWERS[id]
      expect(answer, id).toBeDefined()
      expect(PHENOMENA[answer!.phenomenon], id).toBeDefined()
      expect(ACTIONS[answer!.action], id).toBeDefined()
    }
  })

  it('どの現象も、どこかの症例の答えになっている', () => {
    const used = new Set(Object.values(QUICK_ANSWERS).map(answer => answer.phenomenon))
    expect([...Object.keys(PHENOMENA)].filter(id => !used.has(id as PhenomenonId))).toEqual([])
  })

  it('まぎらわしい組みは、表にある現象だけ', () => {
    for (const group of SIMILAR_PHENOMENA)
      for (const id of group) expect(PHENOMENA[id]).toBeDefined()
  })

  it.each(_yamlIds)('%s: 選択肢の数は難易度どおり・正解を含む・重複しない', id => {
    const difficulty = DIFFICULTY_BY_CASE[id]!
    for (let seed = 1; seed <= 20; seed++) {
      const choices = quickChoices(id, difficulty, _random(seed))
      const count = CHOICE_COUNT[difficulty]
      expect(choices.phenomena).toHaveLength(count)
      expect(choices.actions).toHaveLength(count)
      expect(new Set(choices.phenomena).size).toBe(count)
      expect(new Set(choices.actions).size).toBe(count)
      expect(choices.phenomena).toContain(QUICK_ANSWERS[id]!.phenomenon)
      expect(choices.actions).toContain(QUICK_ANSWERS[id]!.action)
    }
  })

  it('不正解は、まぎらわしい組みから先に取る', () => {
    // 完全房室ブロック(初級・3 択)の不正解は、完全房室ブロックを含む組みから出る
    const similar = SIMILAR_PHENOMENA.filter(group => group.includes('complete_av_block')).flat()
    for (let seed = 1; seed <= 20; seed++) {
      const { phenomena } = quickChoices('pm-001', 1, _random(seed))
      for (const id of phenomena) expect(similar).toContain(id)
    }
  })

  it('症例で同じく正しいもの(NOT_WRONG)は不正解に出さない・正解そのものは入れない', () => {
    for (const [id, notWrong] of Object.entries(NOT_WRONG)) {
      const answer = QUICK_ANSWERS[id]!
      expect(notWrong.phenomena ?? [], id).not.toContain(answer.phenomenon)
      expect(notWrong.actions ?? [], id).not.toContain(answer.action)
      for (const difficulty of [1, 2, 3] as const) {
        for (let seed = 1; seed <= 30; seed++) {
          const choices = quickChoices(id, difficulty, _random(seed))
          for (const p of notWrong.phenomena ?? []) expect(choices.phenomena, id).not.toContain(p)
          for (const a of notWrong.actions ?? []) expect(choices.actions, id).not.toContain(a)
        }
      }
    }
  })

  it('pm-025・pm-026: もとの調律の Wenckebach を不正解に出さない', () => {
    for (const id of ['pm-025', 'pm-026'])
      for (let seed = 1; seed <= 30; seed++)
        expect(quickChoices(id, 3, _random(seed)).phenomena).not.toContain('wenckebach')
  })

  it('選択肢の数は初級 3・中級 4・上級 5', () => {
    expect(CHOICE_COUNT).toEqual({ 1: 3, 2: 4, 3: 5 })
  })
})

describe('ペースメーカークイック判定の採点', () => {
  const answer = QUICK_ANSWERS['pm-014']!

  it('現象 30+対処 10 に難易度の倍率をかける', () => {
    const all = scorePacemakerQuick(answer, answer, 3)
    expect(all.basePoints).toBe(40)
    expect(all.points).toBe(80)
    expect(all.stars).toBe(3)
    expect(scorePacemakerQuick(answer, answer, 2).points).toBe(60)
  })

  it('星は ★1 現象・★2 対処・★3 両方', () => {
    const phenomenonOnly = scorePacemakerQuick(
      { phenomenon: answer.phenomenon, action: 'keep_settings' },
      answer,
      1
    )
    expect(phenomenonOnly.starsMet).toEqual([true, false, false])
    expect(phenomenonOnly.points).toBe(30)
    const actionOnly = scorePacemakerQuick({ phenomenon: 'pmt', action: answer.action }, answer, 1)
    expect(actionOnly.starsMet).toEqual([false, true, false])
    expect(actionOnly.stars).toBe(1)
    expect(PACEMAKER_QUICK_STAR_LABELS).toHaveLength(3)
  })

  it('現象が正解なら、問題点を見抜いたバッジの数が増える(クイック判定だけ)', () => {
    const result = {
      sim: 'pacemaker' as const,
      caseId: 'pm-014',
      mode: 'quick' as const,
      stars: 3,
      points: 40,
      items: { 'quick.phenomenon': true, 'quick.action': true }
    }
    const info = { id: 'pm-014', category: 'sensing', problem: 'oversensing' }
    expect(updatePacemakerCounters({}, result, info)['detect_oversensing']).toBe(1)
    // ランダムの連続には数えない
    expect(updatePacemakerCounters({}, result, info)['random_star3_streak']).toBeUndefined()
    // 通常版の記録に quick の項目があっても数えない
    expect(
      updatePacemakerCounters({}, { ...result, mode: 'random' }, info)['detect_oversensing']
    ).toBeUndefined()
  })
})

describe('ペースメーカークイック判定の見どころの波形', () => {
  beforeAll(() => {
    loadCore(_read('../../../wasm/sim-pacemaker/sim_pacemaker_bg.wasm'))
  })

  const _record = (id: string, json: string) => {
    const clip = quickClip(parseScenarioDoc(json), id)
    const engine = new PacemakerEngine(json, clip.request.seed)
    const { samples, events } = runRecording(engine, clip.request)
    const channels = channelCount()
    engine.free()
    return { clip, samples, channels, events }
  }
  const _within = (events: SimEvent[], from: number, to: number) =>
    events.filter(event => event.tick >= from && event.tick < to)

  it.each(_scenarios.map(scenario => [scenario.id, scenario]))(
    '%s: 流す区間は CLIP_MAX_S 秒まで・解説の決め手の区間を含む',
    (_id, { id, json }) => {
      const { clip, samples, channels } = _record(id, json)
      const ticks = clip.request.ticks
      expect(ticks - clip.fromTick).toBeLessThanOrEqual(CLIP_MAX_S * 1000)
      expect(ticks - clip.fromTick).toBeGreaterThanOrEqual(10_000)
      expect(Math.floor(samples.length / channels)).toBeGreaterThanOrEqual(ticks - 1)
      const strip = parseScenarioDoc(json).debrief.figures?.strip
      if (strip && !CLIP_OVERRIDES[id]) {
        expect(clip.fromTick).toBeLessThanOrEqual(strip.start_s * 1000)
        expect(ticks).toBeGreaterThanOrEqual((strip.start_s + strip.length_s) * 1000)
      }
    }
  )

  it('答えになる操作(DDD への変更・モードスイッチ・心房の出力)は流さない', () => {
    for (const id of Object.keys(CLIP_OVERRIDES)) {
      const scenario = _scenarios.find(item => item.id === id)!
      expect(quickClip(parseScenarioDoc(scenario.json), id).request.commands).toEqual([])
    }
  })

  it('pm-026: AAI で心室が抜ける(心房の刺激より心室の拍が少ない)', () => {
    const scenario = _scenarios.find(item => item.id === 'pm-026')!
    const { clip, events } = _record(scenario.id, scenario.json)
    const shown = _within(events, clip.fromTick, clip.request.ticks)
    const aPaces = shown.filter(event => event.type === 'pace' && event.chamber === 'a').length
    const vBeats = shown.filter(event => event.type === 'beat' && event.chamber === 'v').length
    expect(aPaces).toBeGreaterThan(vBeats)
  })

  it('設定を変えたら、見どころの初めに「プログラム」を入れて録り直す', () => {
    const base = {
      ticks: 1000,
      seed: '1',
      commands: [{ tick: 5, command: { type: 'set_activity' as const, level: 1 } }]
    }
    expect(programmedRequest(base, {})).toBe(base)
    const request = programmedRequest(base, { lower_rate_bpm: 50 })
    expect(request.commands[0]).toEqual({
      tick: 0,
      command: { type: 'program', lower_rate_bpm: 50 }
    })
    expect(request.commands[1]).toEqual(base.commands[0])
  })

  it('pm-026: DDD に変えて録り直すと、心室が抜けなくなる(元の設定の表示も重ねる)', () => {
    const scenario = _scenarios.find(item => item.id === 'pm-026')!
    const doc = parseScenarioDoc(scenario.json)
    const clip = quickClip(doc, scenario.id)
    const request = programmedRequest(clip.request, { mode: 'DDD' })
    const engine = new PacemakerEngine(scenario.json, request.seed)
    const { events } = runRecording(engine, request)
    engine.free()
    const shown = _within(events, clip.fromTick, request.ticks)
    const aBeats = shown.filter(event => event.type === 'pace' && event.chamber === 'a').length
    const vBeats = shown.filter(
      event => (event.type === 'beat' || event.type === 'pace') && event.chamber === 'v'
    ).length
    expect(vBeats).toBeGreaterThanOrEqual(aBeats)
  })

  it('pm-028: f 波に追従して心室を速く刺激する(100 /分以上)', () => {
    const scenario = _scenarios.find(item => item.id === 'pm-028')!
    const { clip, events } = _record(scenario.id, scenario.json)
    const shown = _within(events, clip.fromTick, clip.request.ticks)
    const vPaces = shown.filter(event => event.type === 'pace' && event.chamber === 'v').length
    const minutes = (clip.request.ticks - clip.fromTick) / 60_000
    expect(vPaces / minutes).toBeGreaterThanOrEqual(100)
  })

  it('pm-029: 心房の刺激の直後に心室の感知がある(クロストーク)', () => {
    const scenario = _scenarios.find(item => item.id === 'pm-029')!
    const { clip, events } = _record(scenario.id, scenario.json)
    const shown = _within(events, clip.fromTick, clip.request.ticks)
    const crosstalk = shown.some(
      pace =>
        pace.type === 'pace' &&
        pace.chamber === 'a' &&
        shown.some(
          sense =>
            sense.type === 'sense' &&
            sense.chamber === 'v' &&
            sense.tick > pace.tick &&
            sense.tick - pace.tick <= 60
        )
    )
    expect(crosstalk).toBe(true)
  })

  it('pm-020・pm-022: 速歩の区間を流す', () => {
    for (const id of ['pm-020', 'pm-022']) {
      const scenario = _scenarios.find(item => item.id === id)!
      expect(quickClip(parseScenarioDoc(scenario.json), id).activity).toBe(2)
    }
  })
})
