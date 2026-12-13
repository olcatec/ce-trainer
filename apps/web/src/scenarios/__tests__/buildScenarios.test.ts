import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { simsToPublish } from '../../../../../scripts/build-scenarios.mjs'

const unreviewed = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../../../scenarios/unreviewed.json', import.meta.url)),
    'utf8'
  )
) as { sims: string[] }

describe('本番のビルドで書き出す sim(scripts/build-scenarios.mjs)', () => {
  const all = ['cath', 'pacemaker', 'ventilator']

  it('本番(PUBLIC_DEPLOY_ENV=production)では監修の前の sim を外す', () => {
    expect(simsToPublish(all, 'production', ['ventilator'])).toEqual(['cath', 'pacemaker'])
  })

  it('テスト系・手元(環境変数なし・ほかの値)ではすべて書き出す', () => {
    expect(simsToPublish(all, undefined, ['ventilator'])).toEqual(all)
    expect(simsToPublish(all, 'dev', ['ventilator'])).toEqual(all)
  })

  it('監修の前の一覧(scenarios/unreviewed.json)に人工呼吸器が入っている(監修が済んだら外し、このテストも直す)', () => {
    expect(unreviewed.sims).toContain('ventilator')
    expect(simsToPublish(all, 'production', unreviewed.sims)).not.toContain('ventilator')
  })
})
