import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCore, PacemakerEngine } from '../engine'
import { runRecording } from '../episodes'
import { noteTick, stripRequest } from '../figures'
import { parseScenarioDoc } from '../scenarioDoc'

const _dir = fileURLToPath(new URL('../../../../public/scenarios/pacemaker/', import.meta.url))
const _read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)))
const _scenarios = readdirSync(_dir)
  .filter(name => /^pm-\d+@\d+\.[0-9a-f]+\.json$/.test(name))
  .map(name => ({ id: name.split('@')[0]!, json: readFileSync(`${_dir}${name}`, 'utf8') }))

beforeAll(() => {
  loadCore(_read('../../../wasm/sim-pacemaker/sim_pacemaker_bg.wasm'))
})

describe('解説の注釈つきの決め手の波形', () => {
  const withStrip = _scenarios.filter(({ json }) => parseScenarioDoc(json).debrief.figures?.strip)

  it.each(withStrip.map(scenario => [scenario.id, scenario]))(
    '%s: 注釈の当て先が区間の中にある',
    (_id, { id, json }) => {
      const spec = parseScenarioDoc(json).debrief.figures!.strip!
      const request = stripRequest(spec, id)
      const engine = new PacemakerEngine(json, request.seed)
      const { events } = runRecording(engine, request)
      engine.free()
      const start = Math.round(spec.start_s * 1000)
      const end = start + Math.round(spec.length_s * 1000)
      for (const note of spec.notes) {
        expect(noteTick(note, events, start, end), note.text).not.toBeNull()
      }
    }
  )
})
