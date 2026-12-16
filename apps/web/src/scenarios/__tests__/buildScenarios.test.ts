import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { modelRun, simsToPublish } from '../../../../../scripts/build-scenarios.mjs'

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

describe('模範の操作の書き出し(modelRun)', () => {
  it('症例は model・基礎の課題は correct の run から、波形に関わる操作だけを残す', () => {
    const command = (type: string) => ({ at_ms: 1000, command: { type } })
    const replay = {
      runs: [
        { name: 'untreated', seed: 1, end_ms: 1000 },
        {
          name: 'model',
          seed: 2,
          end_ms: 9000,
          commands: [
            command('set_settings'),
            command('ask_question'),
            command('answer_question'),
            command('answer_findings'),
            command('set_alarm_limits'),
            command('finish')
          ]
        }
      ]
    }
    expect(modelRun(replay)).toEqual({
      seed: 2,
      end_ms: 9000,
      commands: [command('set_settings'), command('set_alarm_limits')]
    })
    expect(modelRun({ runs: [{ ...replay.runs[1], name: 'correct' }] })?.seed).toBe(2)
    expect(modelRun({ runs: [replay.runs[0]] })).toBeNull()
  })
})
