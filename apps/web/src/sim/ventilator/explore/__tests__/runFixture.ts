import { LungHistory } from '../lungHistory'
import { LungRun, type LungReady, type RunResult, type SetVent } from '../lungRun'

/** Worker と同じ運転をテスト用の時計で進める。 */
export function runFixture(scenario: string) {
  let now = 0
  let ready!: LungReady
  let history!: LungHistory
  let error: string | undefined
  const post = (result: RunResult) => {
    switch (result.type) {
      case 'ready':
        ready = result
        history = new LungHistory(result)
        break
      case 'frame':
        history.push(result.frame)
        break
      case 'settings':
        error = result.error
        if (!error) history.confirm(result.settings, result.tick)
        break
      case 'failed':
        throw new Error('simulation failed')
    }
  }
  const run = new LungRun(scenario, post, () => now)
  return {
    history,
    ready,
    run,
    advance: (ms: number, step = 250) => {
      const end = now + ms
      while (now < end) {
        now = Math.min(now + step, end)
        run.frame()
      }
    },
    apply: (command: SetVent) => {
      run.receive(command)
      if (error) throw new Error(error)
    }
  }
}

/** 初期履歴にある最後の完全な周期をテスト用に抜き出す。 */
export function observeBreath(scenario: string) {
  const { run, ready, history } = runFixture(scenario)
  run.free()
  const { frame, intervalMs, settings, stride } = ready
  const starts = frame.events.filter(event => event.type === 'breath_start')
  const begin = starts.at(-2)!.tick!
  const end = starts.at(-1)!.tick!
  const from = Math.ceil(begin / intervalMs) - 1
  const to = Math.ceil(end / intervalMs) - 1
  const measure = frame.view.last_breath!
  return {
    settings,
    stride,
    intervalMs,
    durationMs: end - begin,
    samples: frame.samples.slice(from * stride, to * stride),
    lungMl: frame.lungMl.slice(from, to),
    peakCcm: measure.peak_ccm,
    inspirationMs: measure.insp_ms,
    vteMl: measure.vte_ml,
    minuteMlpm: frame.view.trend?.minute_volume_mlpm,
    backup: frame.view.backup,
    limited: history.limited,
    actual: history.actual
  }
}
