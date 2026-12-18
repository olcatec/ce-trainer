/**
 * 症例の走行のパターン(quiz/variants.ts)が、作り直しの前後で同じ形を返すか。
 * 「バーチャル冠動脈」のために、症例に依らない乱択(variantAnatomy)を取り出した(2026-12-16)。
 * 既存8症例 × 30 パターンの結果の JSON の要約が、取り出す前の値と同じこと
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

/** 取り出す前(main cc30869)の値 */
const BEFORE = '9e2c51fbff6a8ea087e7e081fffd98e4afee42983b4cf4f218868d619aa0a9e2'

describe('症例の走行のパターン', () => {
  it('既存8症例 × 30 パターンが、取り出す前と同じ', () => {
    // 呼吸は 2026-12-17 に全症例を安静の呼吸にした(走行のパターンとは関係ないので、取り出す前の値にそろえて比べる)
    expect(cases).toHaveLength(8)
    const all = cases.flatMap(doc =>
      Array.from({ length: VARIANT_COUNT }, (_, k) => {
        const variant = caseVariant(doc, k)
        return { ...variant, patient: { ...variant.patient, breath: 'hold' } }
      })
    )
    const digest = createHash('sha256').update(JSON.stringify(all)).digest('hex')
    expect(digest).toBe(BEFORE)
  })
})
