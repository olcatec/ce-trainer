import { describe, expect, it } from 'vitest'
import {
  alarmTonePattern,
  MonitorAlarmSound,
  type AudioContextLike,
  type TimerLike
} from '../audio'

function fakes() {
  const starts: Array<{ when: number; freq: number }> = []
  const timers = new Map<number, { callback: () => void; ms: number }>()
  let nextId = 1
  let created = 0
  const param = () => {
    let last = 0
    return {
      setValueAtTime: (value: number) => (last = value),
      linearRampToValueAtTime: () => undefined,
      get value() {
        return last
      }
    }
  }
  const context: AudioContextLike = {
    currentTime: 10,
    destination: {},
    createOscillator() {
      const frequency = param()
      return {
        type: 'sine',
        frequency,
        connect: () => undefined,
        start: (when: number) => starts.push({ when, freq: frequency.value }),
        stop: () => undefined
      }
    },
    createGain: () => ({ gain: param(), connect: () => undefined })
  }
  const timer: TimerLike = {
    set: (callback, ms) => {
      timers.set(nextId, { callback, ms })
      return nextId++
    },
    clear: id => void timers.delete(id)
  }
  const createContext = () => {
    created++
    return context
  }
  return { starts, timers, timer, createContext, created: () => created }
}

describe('アラームの音', () => {
  it('優先度ごとに鳴らし方が違う(緊急ほど高く・多く・短い間隔)', () => {
    const crisis = alarmTonePattern('crisis')
    const warning = alarmTonePattern('warning')
    const advisory = alarmTonePattern('advisory')
    expect(crisis.steps.length).toBeGreaterThan(warning.steps.length)
    expect(warning.steps.length).toBeGreaterThan(advisory.steps.length)
    expect(crisis.steps[0]!.freqHz).toBeGreaterThan(warning.steps[0]!.freqHz)
    expect(warning.steps[0]!.freqHz).toBeGreaterThan(advisory.steps[0]!.freqHz)
    expect(crisis.repeatMs).toBeLessThan(warning.repeatMs)
    expect(warning.repeatMs).toBeLessThan(advisory.repeatMs)
  })

  it('初めは切ってあり、鳴らさない(AudioContext も作らない)', () => {
    const f = fakes()
    const sound = new MonitorAlarmSound({ createContext: f.createContext, timer: f.timer })
    sound.play('crisis')
    expect(sound.enabled).toBe(false)
    expect(sound.sounding).toBeNull()
    expect(f.created()).toBe(0)
    expect(f.starts).toHaveLength(0)
  })

  it('入れると鳴らし、繰り返し、止めると次を予約しない', () => {
    const f = fakes()
    const sound = new MonitorAlarmSound({ createContext: f.createContext, timer: f.timer })
    sound.play('warning')
    sound.setEnabled(true)
    expect(sound.sounding).toBe('warning')
    expect(f.starts.map(s => s.freq)).toEqual([780, 780, 780])
    expect(f.starts[0]!.when).toBe(10)
    const [id, entry] = [...f.timers.entries()][0]!
    expect(entry.ms).toBe(8000)
    // 時間が来たら(本物の setTimeout と同じく)予約は消える
    f.timers.delete(id)
    entry.callback()
    expect(f.starts).toHaveLength(6)
    sound.stop()
    expect(f.timers.size).toBe(0)
    expect(sound.sounding).toBeNull()
  })

  it('優先度が上がれば鳴らし方を替え、同じなら鳴らし直さない', () => {
    const f = fakes()
    const sound = new MonitorAlarmSound({ createContext: f.createContext, timer: f.timer })
    sound.setEnabled(true)
    sound.play('advisory')
    sound.play('advisory')
    expect(f.starts).toHaveLength(2)
    sound.play('crisis')
    expect(f.starts.slice(2).map(s => s.freq)).toEqual([960, 960, 960, 960, 960])
    expect(f.timers.size).toBe(1)
    sound.setEnabled(false)
    expect(f.timers.size).toBe(0)
    expect(f.created()).toBe(1)
  })
})
