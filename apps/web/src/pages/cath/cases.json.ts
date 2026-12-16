import type { APIRoute } from 'astro'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import { readCathCases } from '@/scenarios/cathIndex'

/** 記録のページ・バッジが使う、症例の番号 → 診断・難易度(「症例を選ぶ」の一覧と同じ内容) */
export const GET: APIRoute = () => {
  const cases = Object.fromEntries(
    readCathCases().map(item => [
      item.entry.id,
      { diagnosis: item.doc.debrief.diagnosis, difficulty: difficultyOf('cath', item.entry.id) }
    ])
  )
  return new Response(JSON.stringify(cases), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  })
}
