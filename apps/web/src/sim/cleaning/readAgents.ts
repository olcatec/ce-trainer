import { parse } from 'yaml'
import { DEVICES, EXTRA } from '@/sim/cleaning/devices'
import { MATERIALS, STAINS, CODES, type Rules } from '@/sim/cleaning/soil'
import raw from '../../../../../scenarios/cleaning/guide/agents.yaml?raw'

function _object(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
}
function _valid(input: unknown): input is Rules {
  if (!_object(input)) return false
  const { stains, allowed } = input
  if (!_object(stains) || !_object(allowed)) return false
  const units = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 255
  return (
    STAINS.every(s => {
      const rule = stains[s]
      return (
        _object(rule) &&
        units(rule.layers) &&
        Array.isArray(rule.power) &&
        rule.power.length === CODES.length &&
        rule.power.every(units)
      )
    }) &&
    DEVICES.every(device => {
      const row = allowed[device]
      return (
        _object(row) &&
        Object.keys(MATERIALS).every(key => {
          const value = row[key]
          return typeof value === 'string' && /^[ABC]+$/.test(value)
        })
      )
    })
  )
}

export function readAgents(yaml = raw): Rules {
  const input: unknown = parse(yaml)
  if (_object(input) && _object(input.allowed))
    for (const id of EXTRA) input.allowed[id] ??= input.extra
  if (!_valid(input)) throw new Error('清拭の汚れと清掃剤の適合表を確認してください')
  return input
}
