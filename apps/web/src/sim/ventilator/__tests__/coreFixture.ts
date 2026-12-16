/** テストの共通の部品: コア(WebAssembly)を Node で読み、症例の JSON を読む */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadCore } from '../engine'

/** 症例のいまの JSON(scripts/build-scenarios.mjs の出力。ファイル名に版と中身のハッシュが入る) */
export function scenarioJson(id: string): string {
  const dir = fileURLToPath(new URL('../../../../public/scenarios/ventilator/', import.meta.url))
  const name = readdirSync(dir).find(file => file.startsWith(`${id}@`))
  if (!name) throw new Error(`${id} がありません`)
  return readFileSync(`${dir}${name}`, 'utf8')
}

export function loadVentilatorCore(): void {
  const path = fileURLToPath(
    new URL('../../../wasm/sim-ventilator/sim_ventilator_bg.wasm', import.meta.url)
  )
  loadCore(readFileSync(path))
}
