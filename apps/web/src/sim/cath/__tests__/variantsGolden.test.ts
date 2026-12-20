/**
 * 症例の走行のパターン(quiz/variants.ts)が同じ条件から再現できるか。
 * 第2版では LAD と後下行枝の分担を連動させ、後側壁枝を最大3本にした。
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { parseCathCase, type CathCaseDoc } from '../quiz/caseDoc'
import { caseVariant, VARIANT_COUNT } from '../quiz/variants'

const DIR = fileURLToPath(new URL('../../../../../../scenarios/cath/', import.meta.url))
const cases: CathCaseDoc[] = readdirSync(DIR)
  .filter(file => /^ca-00[1-8]\.yaml$/.test(file))
  .sort()
  .map(file => parseCathCase(JSON.stringify(parse(readFileSync(DIR + file, 'utf8')))))

const _EXPECTED = 'be49531f6ee14fdef7c7895619b282234bd926106b0a58f5fae0961dc6ba197e'

describe('症例の走行のパターン', () => {
  it('既存8症例 × 30 パターンが第2版の基準と同じ', () => {
    // 呼吸は 2026-12-17 に全症例を安静の呼吸にした(走行のパターンとは関係ないので、取り出す前の値にそろえて比べる)
    expect(cases).toHaveLength(8)
    const all = cases.flatMap(doc =>
      Array.from({ length: VARIANT_COUNT }, (_, k) => {
        const variant = caseVariant(doc, k)
        return { ...variant, patient: { ...variant.patient, breath: 'hold' } }
      })
    )
    const digest = createHash('sha256').update(JSON.stringify(all)).digest('hex')
    expect(digest).toBe(_EXPECTED)
  })
})
