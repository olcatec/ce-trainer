/**
 * エピソードの保存波形を作る。同じコアをこの症例の設定で早回しし、検出の前後を記録する(Worker の record)。
 * 実機の保存波形と同じく、心房・心室の心内心電図とマーカーを残し、検出(発作の始まり)の前から見られるようにする
 */
import type { Episode } from './scenarioDoc'
import type { Command, SimEvent } from './types'

const _DEFAULT_LENGTH_S = 20
/** 検出の前に残す長さの目安(秒)。始まりを記録の中から探すときに使う */
export const PRE_ONSET_S = 8

export interface RecordingRequest {
  ticks: number
  seed: string
  commands: { tick: number; command: Command }[]
}

/** 保存波形。samples は 1 刻みにつき channels 個(0: 体表・1: 心房・2: 心室) */
export interface EpisodeTrace {
  samples: Float32Array
  events: SimEvent[]
  channels: number
  /** 検出(発作の始まり)の刻み */
  onsetTick: number
}

/** 記録の作り方を、コアへの操作の並びにする。seed はエピソードごとに決まった値(毎回同じ波形) */
export function recordingRequest(episode: Episode, index: number): RecordingRequest {
  const spec = episode.recording ?? {}
  const commands: RecordingRequest['commands'] = []
  if (spec.activity)
    commands.push({ tick: 0, command: { type: 'set_activity', level: spec.activity } })
  if (spec.before) commands.push({ tick: 0, command: { type: 'patch_heart', ...spec.before } })
  if (spec.during && spec.onset_s !== undefined) {
    commands.push({ tick: spec.onset_s * 1000, command: { type: 'patch_heart', ...spec.during } })
  }
  if (spec.after && spec.end_s !== undefined) {
    commands.push({ tick: spec.end_s * 1000, command: { type: 'patch_heart', ...spec.after } })
  }
  return {
    ticks: (spec.length_s ?? _DEFAULT_LENGTH_S) * 1000,
    seed: String(7919 * (index + 1) + episode.days_ago),
    commands
  }
}

const _beats = (events: SimEvent[], chamber: 'a' | 'v') =>
  events.filter(
    e => (e.type === 'pace' || (e.type === 'sense' && !e.refractory)) && e.chamber === chamber
  )

/**
 * 検出(発作の始まり)の刻み。作り方に onset_s があればそこ。無ければ記録の中から探す:
 * 心房の高いレートはモードスイッチに入ったところ、心室の高いレートは速い拍が 5 つ続いたところ
 */
export function findOnset(episode: Episode, events: SimEvent[]): number {
  const spec = episode.recording ?? {}
  if (spec.onset_s !== undefined) return spec.onset_s * 1000
  if (episode.kind === 'atrial_high_rate') {
    const entry = events.find(e => e.type === 'mode_switch' && e.active)
    return entry?.tick ?? PRE_ONSET_S * 1000
  }
  const fast = 60_000 / (episode.rate_bpm * 0.9)
  const beats = _beats(events, 'v')
  let run = 0
  for (let i = 1; i < beats.length; i++) {
    const current = beats[i]
    const previous = beats[i - 1]
    if (!current || !previous) continue
    run = current.tick - previous.tick <= fast ? run + 1 : 0
    if (run >= 5) return beats[i - 5]?.tick ?? current.tick
  }
  return PRE_ONSET_S * 1000
}

/**
 * 検出の後 `windowMs` の、心房・心室の平均レート(/分)。刺激と感知(不応期の感知も含む。心房細動の f 波を数える)。
 * 拍が 2 つなければ null
 */
export function averageRates(
  events: SimEvent[],
  onsetTick: number,
  windowMs = 4000
): { a: number | null; v: number | null } {
  const rate = (chamber: 'a' | 'v'): number | null => {
    const ticks = events
      .filter(e => (e.type === 'pace' || e.type === 'sense') && e.chamber === chamber)
      .map(e => e.tick)
      .filter(tick => tick >= onsetTick && tick < onsetTick + windowMs)
    const first = ticks[0]
    const last = ticks[ticks.length - 1]
    if (ticks.length < 2 || first === undefined || last === undefined || last === first) return null
    return Math.round((60_000 * (ticks.length - 1)) / (last - first))
  }
  return { a: rate('a'), v: rate('v') }
}

/** 記録を作るのに要る、コアのエンジンの口(Worker の PacemakerEngine) */
export interface RecordingEngine {
  apply(command: Command): void
  step(ticks: number): { samples: Float32Array; events: SimEvent[] }
}

/** 操作の並びのとおりにエンジンを早回しし、波形と出来事をまとめる */
export function runRecording(
  engine: RecordingEngine,
  request: Pick<RecordingRequest, 'ticks' | 'commands'>
): { samples: Float32Array; events: SimEvent[] } {
  const parts: Float32Array[] = []
  const events: SimEvent[] = []
  let at = 0
  const advance = (until: number) => {
    if (until <= at) return
    const result = engine.step(until - at)
    parts.push(result.samples)
    events.push(...result.events)
    at = until
  }
  for (const { tick, command } of [...request.commands].sort((a, b) => a.tick - b.tick)) {
    advance(tick)
    engine.apply(command)
  }
  advance(request.ticks)
  const samples = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    samples.set(part, offset)
    offset += part.length
  }
  return { samples, events }
}

/** エピソードの保存波形を作り、検出の刻みを付けて返す。record は Worker での記録(session.record) */
export async function recordTrace(
  record: (
    request: RecordingRequest
  ) => Promise<{ samples: Float32Array; events: SimEvent[]; channels: number }>,
  episode: Episode | undefined,
  index: number
): Promise<EpisodeTrace> {
  if (!episode) throw new Error('エピソードがありません')
  const { samples, events, channels } = await record(recordingRequest(episode, index))
  return { samples, events, channels, onsetTick: findOnset(episode, events) }
}
