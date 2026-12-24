import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCore, PacemakerEngine } from '../engine'
import { BASE_DEVICE, PROGRAM_DEFAULTS, baseScenarioJson } from '../explore/baseScenario'
import {
  baseState,
  patchCommands,
  rheobaseFor,
  thresholdCv,
  type VirtualState
} from '../explore/heartState'
import { mergeOverrides, parseDeviceValue, presetDevice } from '../explore/device'
import { decodeHash, encodeHash } from '../explore/hash'
import { PRESETS, presetById, presetProgram, presetState, type Preset } from '../explore/presets'
import type { Command, SimEvent } from '../types'

const _read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)))

beforeAll(() => {
  loadCore(_read('../../../wasm/sim-pacemaker/sim_pacemaker_bg.wasm'))
})

/** 前のプリセット(と状態)から次のプリセットへ移るコマンド。画面と同じ組み立て */
function transition(
  from: { preset?: Preset; state: VirtualState },
  to: Preset | undefined
): Command[] {
  const commands: Command[] = []
  commands.push({ type: 'program', ...presetProgram(to) })
  commands.push(...patchCommands(from.state, presetState(to)))
  commands.push({ type: 'set_activity', level: to?.activity ?? 0 })
  return commands
}

/** もとのシナリオで 3 秒回してからプリセットに移り、settle 秒待ってから seconds 秒の出来事を集める */
function run(preset: Preset, seconds = 20, settle = 4) {
  const engine = new PacemakerEngine(baseScenarioJson(), '7')
  engine.step(3000)
  for (const command of transition({ state: baseState() }, preset)) engine.apply(command)
  engine.step(settle * 1000)
  const events = engine.step(seconds * 1000).events
  const view = engine.view()
  engine.free()
  return { events, view }
}

const paces = (events: SimEvent[], chamber: 'a' | 'v') =>
  events.flatMap(event => (event.type === 'pace' && event.chamber === chamber ? [event] : []))
const senses = (events: SimEvent[], chamber: 'a' | 'v') =>
  events.flatMap(event => (event.type === 'sense' && event.chamber === chamber ? [event] : []))
const beats = (events: SimEvent[], chamber: 'a' | 'v', origin?: string) =>
  events.filter(
    event =>
      event.type === 'beat' &&
      event.chamber === chamber &&
      (origin === undefined || event.origin === origin)
  )

describe('バーチャルペースメーカプログラマのもとのシナリオ', () => {
  it('コアが読める・初めは DDD で刺激が出ない(洞調律 70 /分が伝わる)', () => {
    const engine = new PacemakerEngine(baseScenarioJson(), '1')
    const { events } = engine.step(10_000)
    expect(engine.view().permanent.mode).toBe(BASE_DEVICE.mode)
    expect(paces(events, 'a')).toHaveLength(0)
    expect(paces(events, 'v')).toHaveLength(0)
    expect(beats(events, 'v', 'conducted').length).toBeGreaterThanOrEqual(10)
    engine.free()
  })

  it('閾値の換算はコアと同じ(0.62 V・強さ–時間曲線)', () => {
    const { v } = baseState().leads
    expect(thresholdCv(v)).toBe(62)
    // 検証の表 #8: 基電流 673,076 nA・520 Ω でパルス幅 200・400・1000・1500 → 88・62・46・42
    const lead = { rheobaseNa: 673_076, impedanceOhm: 520 }
    expect([200, 400, 1000, 1500].map(pw => thresholdCv(lead, pw))).toEqual([88, 62, 46, 42])
    for (const volts of [0.5, 1, 2.5, 4, 7.5])
      expect(thresholdCv({ rheobaseNa: rheobaseFor(volts, 600), impedanceOhm: 600 })).toBe(
        Math.round(volts * 100)
      )
  })

  it('洞停止は「何拍ごと」を動かすだけで起きる(止まる長さは初めの値)', () => {
    const engine = new PacemakerEngine(baseScenarioJson(), '1')
    engine.step(2000)
    const next = baseState()
    next.heart.pauseEvery = 3
    const commands = patchCommands(baseState(), next)
    expect(commands).toEqual([{ type: 'patch_heart', sinus_pause_every: 3 }])
    for (const command of commands) engine.apply(command)
    // 洞が止まると、DDD 60 の機器が心房を刺激して補う(止まらなければ AP は出ない)
    expect(paces(engine.step(15_000).events, 'a').length).toBeGreaterThan(0)
    engine.free()
  })

  it('閾値を高くしても、基電流はコアの範囲に収まる', () => {
    expect(rheobaseFor(9.5, 100)).toBeLessThanOrEqual(50_000_000)
    expect(rheobaseFor(10, 100)).toBe(50_000_000)
  })

  it('変えなければコマンドは無い・変えた項目だけ送る', () => {
    expect(patchCommands(baseState(), baseState())).toEqual([])
    const next = baseState()
    next.heart.avBlock = 'complete'
    next.leads.v.tWaveUv = 1500
    expect(patchCommands(baseState(), next)).toEqual([
      { type: 'patch_heart', av_block: 'complete' },
      { type: 'patch_lead', chamber: 'v', t_wave_uv: 1500 }
    ])
  })
})

/** プリセットごとに、波形に出るはずの現象 */
const EXPECT: Record<
  string,
  (events: SimEvent[], view: ReturnType<PacemakerEngine['view']>) => void
> = {
  normal: events => {
    expect(paces(events, 'a').length + paces(events, 'v').length).toBe(0)
  },
  'sinus-brady': events => {
    expect(paces(events, 'a').length).toBeGreaterThanOrEqual(17)
    expect(paces(events, 'v')).toHaveLength(0)
  },
  // 洞停止がずっと続く: 心房の感知(自己の P 波)は出ず、心房の刺激が続く(2026-12-20 オーナー指示)
  'sinus-arrest': events => {
    expect(paces(events, 'a').length).toBeGreaterThan(5)
    expect(senses(events, 'a')).toHaveLength(0)
  },
  chronotropic: (events, view) => {
    expect(view.activity).toBe(2)
    // 速歩でも 60 /分を超えない
    expect(beats(events, 'a').length).toBeLessThanOrEqual(20)
  },
  'slow-af': (events, view) => {
    expect(view.permanent.mode).toBe('VVI')
    expect(paces(events, 'v').length).toBeGreaterThan(0)
    expect(beats(events, 'v', 'conducted').length).toBeGreaterThan(0)
  },
  'af-mode-switch': (_events, view) => {
    expect(view.output.mode).toBe('DDI')
  },
  'atrial-tachycardia': (_events, view) => {
    expect(view.output.mode).toBe('DDI')
  },
  'first-degree': events => {
    expect(paces(events, 'v').length).toBeGreaterThanOrEqual(20)
    expect(paces(events, 'a')).toHaveLength(0)
  },
  wenckebach: events => {
    const conducted = beats(events, 'v', 'conducted').length
    const paced = paces(events, 'v').length
    expect(conducted).toBeGreaterThan(paced * 2)
    expect(paced).toBeGreaterThan(0)
  },
  mobitz2: events => {
    const conducted = beats(events, 'v', 'conducted').length
    const paced = paces(events, 'v').length
    expect(conducted).toBeGreaterThan(paced * 3)
    expect(paced).toBeGreaterThan(0)
  },
  'two-to-one': events => {
    const conducted = beats(events, 'v', 'conducted').length
    const paced = paces(events, 'v').length
    expect(Math.abs(conducted - paced)).toBeLessThanOrEqual(2)
  },
  cavb: events => {
    expect(beats(events, 'v', 'conducted')).toHaveLength(0)
    expect(paces(events, 'v').every(pace => pace.outcome === 'capture')).toBe(true)
  },
  'cavb-dependent': events => {
    expect(beats(events, 'v', 'escape')).toHaveLength(0)
    expect(paces(events, 'v').length).toBeGreaterThanOrEqual(20)
  },
  'threshold-rise': events => {
    expect(paces(events, 'v').some(pace => pace.outcome === 'no_capture_subthreshold')).toBe(true)
    expect(beats(events, 'v', 'escape').length).toBeGreaterThan(0)
  },
  dislodgement: events => {
    expect(paces(events, 'a').some(pace => pace.outcome === 'no_capture_subthreshold')).toBe(true)
  },
  'lead-fracture': events => {
    const v = paces(events, 'v')
    expect(v.some(pace => pace.outcome === 'capture')).toBe(true)
    expect(v.some(pace => pace.outcome === 'no_capture_subthreshold')).toBe(true)
  },
  'insulation-failure': (_events, view) => {
    expect(view.v_impedance_ohm).toBe(180)
  },
  'a-undersensing': events => {
    expect(paces(events, 'a').some(pace => pace.outcome === 'no_capture_refractory')).toBe(true)
  },
  'pvc-bigeminy': events => {
    // 心室の拍の半分ほどが PVC
    const pvc = beats(events, 'v', 'premature').length
    expect(pvc).toBeGreaterThanOrEqual(8)
    expect(pvc * 2).toBeGreaterThanOrEqual(beats(events, 'v').length - 2)
  },
  'pvc-undersensing': events => {
    // PVC に VS が付かず、PVC の 350 ms 後に心室の刺激が捕捉する
    const pvc = beats(events, 'v', 'premature')
    expect(pvc.length).toBeGreaterThan(0)
    const sensed = new Set(senses(events, 'v').map(sense => sense.tick))
    expect(pvc.every(beat => !sensed.has(beat.tick))).toBe(true)
    const v = paces(events, 'v')
    expect(
      pvc.some(beat => v.some(vp => vp.tick - beat.tick === 350 && vp.outcome === 'capture'))
    ).toBe(true)
  },
  'v-undersensing': events => {
    expect(beats(events, 'v', 'conducted').length).toBeGreaterThan(0)
    expect(paces(events, 'v').some(pace => pace.outcome !== 'capture')).toBe(true)
  },
  't-wave-oversensing': events => {
    const v = beats(events, 'v').length
    expect(senses(events, 'v').filter(sense => !sense.refractory).length).toBeGreaterThan(0)
    expect(senses(events, 'v').length).toBeGreaterThan(v - paces(events, 'v').length)
  },
  'far-field': events => {
    expect(senses(events, 'a').some(sense => sense.refractory)).toBe(true)
  },
  'safety-pvc': events => {
    // 心房の刺激の直後の PVC を感知し、110 ms 後に心室を刺激する(偽フュージョン)
    const a = paces(events, 'a')
    const safety = paces(events, 'v').filter(
      vp => vp.outcome === 'pseudofusion' && a.some(ap => vp.tick - ap.tick === 110)
    )
    expect(safety.length).toBeGreaterThan(0)
    expect(beats(events, 'v', 'premature').length).toBeGreaterThanOrEqual(safety.length)
  },
  crosstalk: events => {
    const a = paces(events, 'a')
    const v = paces(events, 'v')
    expect(a.some(ap => v.some(vp => vp.tick - ap.tick >= 100 && vp.tick - ap.tick <= 115))).toBe(
      true
    )
  },
  'pvc-response': events => {
    // PVC は出るが、逆行性の P 波は延びた PVARP の中(AR)で、上限レートの心室の刺激が続かない
    expect(beats(events, 'v', 'premature').length).toBeGreaterThan(0)
    expect(senses(events, 'a').some(sense => sense.refractory)).toBe(true)
    const v = paces(events, 'v')
    const fast = v.filter((vp, i) => i > 0 && vp.tick - v[i - 1]!.tick < 600)
    expect(fast.length).toBeLessThanOrEqual(1)
  },
  pmt: events => {
    // 上限レート(120 /分)近くで心室を刺激する
    expect(paces(events, 'v').length).toBeGreaterThanOrEqual(35)
  },
  rnrvas: events => {
    // 心房の刺激が不応期で捕捉せず、心室の刺激は下限レート(70 /分)のまま
    const a = paces(events, 'a')
    expect(a.length).toBeGreaterThan(0)
    expect(a.every(pace => pace.outcome === 'no_capture_refractory')).toBe(true)
    expect(
      events.some(event => event.type === 'atrial_activation' && event.source === 'retrograde')
    ).toBe(true)
    expect(paces(events, 'v').length).toBeLessThanOrEqual(25)
  },
  'va-conduction': events => {
    const v = paces(events, 'v')
    const a = beats(events, 'a')
    expect(v.length).toBeGreaterThan(0)
    expect(
      a.some(beat => v.some(vp => beat.tick - vp.tick > 150 && beat.tick - vp.tick < 300))
    ).toBe(true)
  },
  fusion: events => {
    expect(
      paces(events, 'v').some(pace => pace.outcome === 'fusion' || pace.outcome === 'pseudofusion')
    ).toBe(true)
  },
  'upper-rate': (events, view) => {
    expect(view.activity).toBe(2)
    expect(senses(events, 'a').length).toBeGreaterThan(paces(events, 'v').length)
  },
  'af-tracking': (_events, view) => {
    expect(view.permanent.mode_switch).toBe(false)
    expect(view.output.mode).toBe('DDD')
  }
}

describe('バーチャルペースメーカプログラマのプリセット', () => {
  it('すべてのプリセットに現象の確かめがある・id が重ならない', () => {
    expect(new Set(PRESETS.map(preset => preset.id)).size).toBe(PRESETS.length)
    expect(PRESETS.map(preset => preset.id).filter(id => !EXPECT[id])).toEqual([])
    expect(PRESETS.length).toBeGreaterThanOrEqual(25)
  })

  it.each(PRESETS.map(preset => [preset.id, preset] as const))(
    '%s: 現象が波形に出る',
    (_id, preset) => {
      const { events, view } = run(preset)
      EXPECT[preset.id]!(events, view)
    }
  )

  it('PVC 応答のプリセットで PVC 応答をオフにすると、PVC から PMT が始まる', () => {
    const engine = new PacemakerEngine(baseScenarioJson(), '7')
    engine.step(3000)
    for (const command of transition({ state: baseState() }, presetById('pvc-response')))
      engine.apply(command)
    engine.apply({ type: 'program', pvc_response: false })
    const v = paces(engine.step(20_000).events, 'v')
    engine.free()
    // 上限レート(130 /分 = 461 ms)の心室の刺激が続く
    const fast = v.filter((vp, i) => i > 0 && Math.abs(vp.tick - v[i - 1]!.tick - 461) <= 2)
    expect(fast.length).toBeGreaterThanOrEqual(10)
  })

  it('プリセットからプリセットへ続けて移っても、コアが断らず、もとに戻せる', () => {
    const engine = new PacemakerEngine(baseScenarioJson(), '3')
    let from: { preset?: Preset; state: VirtualState } = { state: baseState() }
    for (const preset of [...PRESETS, ...[...PRESETS].reverse()]) {
      for (const command of transition(from, preset)) engine.apply(command)
      engine.step(1500)
      from = { preset, state: presetState(preset) }
    }
    for (const command of transition(from, presetById('normal'))) engine.apply(command)
    engine.step(4000)
    const { events } = engine.step(10_000)
    expect(engine.view().permanent.mode).toBe('DDD')
    expect(engine.view().permanent.mode_switch).toBe(true)
    expect(paces(events, 'a').length + paces(events, 'v').length).toBe(0)
    engine.free()
  })
})

describe('バーチャルペースメーカプログラマの URL の #', () => {
  it('プリセットと変えた値だけを載せ、そのまま戻せる', () => {
    const preset = presetById('cavb')!
    const state = presetState(preset)
    expect(encodeHash(preset, state)).toBe('preset=cavb')
    state.heart.sinusRate = 40
    state.heart.avBlock = 'wenckebach'
    state.leads.v.tWaveUv = 1500
    const hash = encodeHash(preset, state)
    expect(hash).toBe('preset=cavb&heart.sinusRate=40&heart.avBlock=wenckebach&v.tWaveUv=1500')
    const back = decodeHash(`#${hash}`)
    expect(back.preset?.id).toBe('cavb')
    expect(back.state).toEqual(state)
  })

  it('知らないプリセット・範囲の外・読めない値は捨てるか範囲に収める', () => {
    const { preset, state } = decodeHash(
      '#preset=nope&heart.sinusRate=999&heart.avBlock=bad&v.waveUv=abc&x.y=1&heart.rhythm=af'
    )
    expect(preset?.id).toBe('normal')
    expect(state.heart.sinusRate).toBe(190)
    expect(state.heart.avBlock).toBe('none')
    expect(state.heart.rhythm).toBe('af')
    expect(state.leads.v.waveUv).toBe(presetState(preset).leads.v.waveUv)
  })

  it('小数は刻みに丸め、プロトタイプの名前は読まない', () => {
    const { state } = decodeHash(
      '#preset=normal&heart.pauseEvery=2.5&v.waveUv=1234.5&heart.toString=1&a.constructor=3&heart.__proto__=1'
    )
    expect(state.heart.pauseEvery).toBe(3)
    expect(state.leads.v.waveUv).toBe(1200)
    expect(Object.hasOwn(state.heart, 'toString')).toBe(false)
  })

  it('変えた機器の設定も載せ、そのまま戻せる', () => {
    const preset = presetById('slow-af')!
    const state = presetState(preset)
    const device = { lower_rate_bpm: 80, v_amplitude_cv: 150, rate_response: true }
    const hash = encodeHash(preset, state, device)
    expect(hash).toBe(
      'preset=slow-af&device.lower_rate_bpm=80&device.v_amplitude_cv=150&device.rate_response=true'
    )
    const back = decodeHash(`#${hash}`)
    expect(back.preset?.id).toBe('slow-af')
    expect(back.device).toEqual(device)
  })

  it('機器の設定の読めない値・範囲の外は捨てるか範囲に収める', () => {
    expect(parseDeviceValue('lower_rate_bpm', '999')).toEqual(['lower_rate_bpm', 150])
    expect(parseDeviceValue('lower_rate_bpm', '63')).toEqual(['lower_rate_bpm', 65])
    expect(parseDeviceValue('mode', 'DDD')).toEqual(['mode', 'DDD'])
    expect(parseDeviceValue('mode', 'XYZ')).toBeNull()
    expect(parseDeviceValue('mode_switch', 'yes')).toBeNull()
    expect(parseDeviceValue('v_blank_ms', '50')).toBeNull()
    expect(parseDeviceValue('av_delay_ms', 'abc')).toBeNull()
    // プログラマでだけ変えられた項目も載せられる
    expect(parseDeviceValue('arp_ms', '305')).toEqual(['arp_ms', 310])
    expect(parseDeviceValue('vp_min', 'av_search')).toEqual(['vp_min', 'av_search'])
    expect(parseDeviceValue('vp_min', 'bad')).toBeNull()
    expect(parseDeviceValue('activity_threshold', '9')).toEqual(['activity_threshold', 5])
    expect(parseDeviceValue('toString', '1')).toBeNull()
  })

  it('コアが断る組み合わせ(上限 ≤ 下限・PVAB > PVARP)になる機器の設定は捨てる', () => {
    const back = decodeHash(
      '#preset=normal&device.lower_rate_bpm=150&device.pvab_ms=300&device.v_amplitude_cv=150'
    )
    expect(back.device).toEqual({ v_amplitude_cv: 150 })
    // 上限も一緒に上げてあれば通す
    const ok = decodeHash('#preset=normal&device.lower_rate_bpm=100&device.upper_rate_bpm=140')
    expect(ok.device).toEqual({ lower_rate_bpm: 100, upper_rate_bpm: 140 })
  })
})

describe('バーチャルペースメーカプログラマの機器の設定', () => {
  it('プリセットは機器の設定をすべて、もと + プリセットの値に戻す', () => {
    const program = presetProgram(presetById('slow-af'))
    const device: Record<string, unknown> = { ...BASE_DEVICE, ...PROGRAM_DEFAULTS, mode: 'VVI' }
    delete device.v_blank_ms
    expect(program).toEqual(device)
    expect('v_blank_ms' in program).toBe(false)
    expect(presetProgram(presetById('normal')).mode).toBe(BASE_DEVICE.mode)
    expect(presetDevice(presetById('slow-af')).mode).toBe('VVI')
  })

  it('戻し先は、コアの初めの機器の設定(ブランキングを除く)と同じ', () => {
    const engine = new PacemakerEngine(baseScenarioJson(), '1')
    const initial: Record<string, unknown> = { ...engine.view().permanent }
    delete initial.v_blank_ms
    delete initial.a_blank_ms
    expect(presetProgram(undefined)).toEqual(initial)
    // プログラマの「設定を変える」でだけ変えられる項目も、プリセットで戻る
    engine.apply({ type: 'program', arp_ms: 300, ams_detect_rate_bpm: 200, response_factor: 12 })
    engine.apply({ type: 'program', ...presetProgram(presetById('normal')) })
    const after: Record<string, unknown> = { ...engine.view().permanent }
    delete after.v_blank_ms
    delete after.a_blank_ms
    expect(after).toEqual(initial)
    engine.free()
  })

  it('プリセットと同じ値に戻した項目は差分から消す', () => {
    const preset = presetById('slow-af')
    let overrides = mergeOverrides(preset, {}, { mode: 'DDD', lower_rate_bpm: 80 })
    expect(overrides).toEqual({ mode: 'DDD', lower_rate_bpm: 80 })
    overrides = mergeOverrides(preset, overrides, { mode: 'VVI' })
    expect(overrides).toEqual({ lower_rate_bpm: 80 })
  })
})
