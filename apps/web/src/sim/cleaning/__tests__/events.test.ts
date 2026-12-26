import { describe, it, expect } from 'vitest'
import { shallowRef } from 'vue'
import { dayNumber, useEvents, eventDevice, printFor, ownsPrint } from '@/sim/cleaning/events'
import { recordCollection, restore } from '@/sim/cleaning/collection'
import { panelMask } from '@/sim/cleaning/faces'
import { huntMask, huntPanel } from '@/sim/cleaning/hunt'
import { rushQueue } from '@/sim/cleaning/rushQueue'
import { DEVICES } from '@/sim/cleaning/devices'

const _today = dayNumber(new Date('2026-12-20T15:00:00Z'))
const _new = () => useEvents(shallowRef({}), 42)

describe('清拭イベント', () => {
  it('解放とレア機器を挟んでも通常の97機種を飛ばさず、先読みで順番を変えない', () => {
    const event = _new()
    const regular = DEVICES.filter(
      id => !['dialysis-console', 'temporary-pacemaker', 'pulse-oximeter'].includes(id)
    )
    const seen = new Set<string>()
    for (let i = 0; i < 160 && seen.size < regular.length; i++) {
      const current = event.slot(i)
      if (regular.includes(current.device)) {
        expect(seen.has(current.device)).toBe(false)
        seen.add(current.device)
      }
      const next = event.slot(i + 1, true)
      expect(event.slot(i + 1, true)).toEqual(next)
      expect(event.slot(i)).toEqual(current)
      event.advance(true)
      expect(event.slot(i + 1)).toEqual(next)
    }
    expect(seen).toEqual(new Set(regular))
  })
  it('図鑑からの選択は全5面。通常の出題順と対象面はそのまま復帰する', () => {
    const event = _new()
    const first = event.slot(0)
    expect(event.scope()).toBe('front')
    event.request('ventilator', false)
    expect(event.scope()).toBe('full')
    expect(event.slot(0).device).toBe('ventilator')
    event.advance(true)
    expect(event.slot(1)).toEqual(first)
    expect(event.scope()).toBe('front')
  })
  it('日本時間の0時に更新し、機器3種の順番と汚れはプレイヤーに依存しない', () => {
    expect(dayNumber(new Date('2026-12-20T14:59:59Z'))).toBe(_today - 1)
    expect(dayNumber(new Date('2026-12-21T14:59:59Z'))).toBe(_today)
    const event = _new()
    event.day.value = _today
    event.pick('cart', false)
    const devices = []
    for (let step = 0; step < 3; step++) {
      const expected = eventDevice({ kind: 'cart', day: _today, step, finished: 0 }, rushQueue(42))
      expect(event.slot(14)).toEqual(expected)
      devices.push(expected.device)
      event.day.value++
      const next = event.slot(10, true)
      expect(event.advance(true)).toBe(step === 2 ? _today : undefined)
      expect(event.slot(10)).toEqual(next)
    }
    expect(new Set(devices).size).toBe(3)
    expect(event.current.value).toBeUndefined()
    expect(event.slot(0)).toEqual({ device: 'patient-monitor', seed: 1 })
  })
  it('清拭中の予約は現在の台を変えず、失敗を挟むとカートの特典は付かない', () => {
    const event = _new()
    const before = event.slot(0)
    expect(event.pick('hunt', true)).toBe(false)
    expect(event.slot(0)).toEqual(before)
    event.pick(undefined, true)
    expect(event.queued.value).toBeUndefined()
    event.pick('cart', true)
    event.advance(true)
    for (const success of [true, false, true]) expect(event.advance(success)).toBeUndefined()
    expect(event.slot(0)).toEqual({ device: 'infusion-pump', seed: 2 })
    event.pick('hunt', false)
    expect(event.advance(true)).toBeUndefined()
    expect(event.normal.value).toBe(1)
  })
  it('達成した日の柄を重複なく追加し、保存を復元しても失わない', () => {
    const result = (day: number, combo = 3) =>
      ({
        sim: 'cleaning',
        caseId: 'infusion-pump',
        mode: 'random',
        points: 30,
        stars: 3,
        items: { areas: true, priority: true, complete: true },
        metrics: { cartDay: day, combo }
      }) as const
    let book = recordCollection({}, result(_today, 2))
    expect(book.prints).toBeUndefined()
    for (let n = 0; n < 4; n++) {
      const day = _today + n
      book = recordCollection(book, result(day))
      expect(ownsPrint(restore(book), printFor(day))).toBe(true)
    }
    expect(book.prints).toBe(14)
    expect(restore(book).cartDay).toBe(_today + 3)
  })
  it('見落としは左右か背面の1区画にあり、除外部に重ならず上下左右に切れない', () => {
    const faces = new Set<string>()
    for (let seed = 7; seed < 13; seed++) {
      const panel = huntPanel(seed)
      faces.add(panel.face)
      const { cells, layers, detail } = huntMask(panel, seed)
      const mask = panelMask(panel).cells
      expect(layers.filter(Boolean).length).toBe(297)
      expect(cells.every((v, i) => v === 0 || (!!mask[i] && !!layers[i] && !!detail[i]))).toBe(true)
    }
    expect(faces).toEqual(new Set(['left', 'right', 'back']))
  })
})
