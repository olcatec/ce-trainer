import type { APIRoute } from 'astro'
import { readVentilatorCaseSummaries } from '@/scenarios/buildIndex'
import { VENTILATOR_OPEN } from '@/simulators'

/**
 * 記録のページ・バッジが使う、症例の番号 → 種類・診断・始めのモード(「症例を選ぶ」の一覧と同じ内容)。
 * 本番のビルドでは空にする(監修の前は症例の内容を本番に出さない。src/simulators.ts の VENTILATOR_OPEN)
 */
export const GET: APIRoute = () => {
  const cases = VENTILATOR_OPEN
    ? Object.fromEntries(
        readVentilatorCaseSummaries().map(item => [
          item.entry.id,
          { kind: item.kind, diagnosis: item.diagnosis, mode: item.mode }
        ])
      )
    : {}
  return new Response(JSON.stringify(cases), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  })
}
