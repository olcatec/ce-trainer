import { parse } from 'yaml'
import { MESSAGE_KEYS } from '@/i18n/keys'
import { STAINS } from '@/sim/cleaning/soil'
import { DEVICES, NAMES } from '@/sim/cleaning/devices'
import { HISTORY_SOURCES } from '@/sim/cleaning/historySources'
import { LINKS, type Tip } from '@/sim/cleaning/tips'
import raw from '../../../../../scenarios/cleaning/guide/tips.yaml?raw'

function _devices(input: unknown) {
  return (
    Array.isArray(input) &&
    input.length > 0 &&
    new Set(input).size === input.length &&
    input.every(id => typeof id === 'string' && Object.hasOwn(NAMES, id))
  )
}

function _valid(input: unknown): input is Tip {
  if (!input || typeof input !== 'object') return false
  const tip = input as Partial<Tip>
  return (
    typeof tip.id === 'string' &&
    !!tip.id &&
    typeof tip.text === 'string' &&
    tip.text.length <= 36 &&
    MESSAGE_KEYS.includes(tip.text) &&
    (tip.detail === undefined ||
      (typeof tip.detail === 'string' && MESSAGE_KEYS.includes(tip.detail))) &&
    typeof tip.source === 'string' &&
    Object.hasOwn(LINKS, tip.source) &&
    (tip.page === undefined ||
      (typeof tip.page === 'number' &&
        Number.isSafeInteger(tip.page) &&
        tip.page > 0 &&
        LINKS[tip.source].endsWith('.pdf'))) &&
    (tip.section === undefined ||
      (tip.page === undefined &&
        typeof tip.section === 'string' &&
        /^[A-Za-z0-9.]{1,12}$/.test(tip.section))) &&
    [tip.device, tip.devices, tip.historyFor, tip.stain].filter(v => v !== undefined).length <= 1 &&
    (tip.devices === undefined || _devices(tip.devices)) &&
    (tip.stain === undefined || STAINS.includes(tip.stain)) &&
    (tip.device === undefined ||
      (typeof tip.device === 'string' && Object.hasOwn(NAMES, tip.device))) &&
    (tip.historyFor === undefined
      ? !Object.hasOwn(HISTORY_SOURCES, tip.source)
      : Object.hasOwn(HISTORY_SOURCES, tip.source) && _devices(tip.historyFor))
  )
}

export function readTips(): Tip[] {
  const items: unknown = parse(raw)
  if (
    !Array.isArray(items) ||
    !items.every(_valid) ||
    new Set(items.map(x => x.id)).size !== items.length ||
    new Set(
      items.filter(x => !x.device && !x.devices && !x.stain && !x.historyFor).map(x => x.text)
    ).size < 2 ||
    DEVICES.some(id => !items.some(x => x.historyFor?.includes(id)))
  )
    throw new Error('清拭のTipsを確認してください')
  return items
}
