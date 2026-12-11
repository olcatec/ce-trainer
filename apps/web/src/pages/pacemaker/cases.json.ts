import type { APIRoute } from 'astro'
import { readCaseSummaries } from '@/scenarios/buildIndex'

/** 記録のページが使う、症例の番号 → 診断・モード(「症例を選ぶ」の一覧と同じ内容) */
export const GET: APIRoute = () => {
  const cases = Object.fromEntries(
    readCaseSummaries('pacemaker').map(item => [
      item.entry.id,
      { diagnosis: item.diagnosis, mode: item.mode }
    ])
  )
  return new Response(JSON.stringify(cases), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  })
}
