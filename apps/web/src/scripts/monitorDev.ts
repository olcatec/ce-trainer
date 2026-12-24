/**
 * 共通の生体情報モニタの確かめのページ(/dev/monitor/)の動き。シミュレータの型を読み込まずに、
 * つまみの仮の値だけでモニタを動かす(共通の部品が単独で動くことの確かめ)。開発用なので文言は i18n の一覧に入れていない
 */
import {
  createMonitorApp,
  defaultMonitorConfig,
  evaluateLimits,
  MonitorAlarmSound,
  topAlarmOf,
  type MonitorAlarm,
  type MonitorConfig,
  type MonitorFrame,
  type MonitorLimits
} from '@/sim/shared/monitor'

const LIMITS: MonitorLimits = {
  hr: { low: 50, high: 120 },
  abp: { low: 90, high: 160 },
  spo2: { low: 90 },
  etco2: { low: 25, high: 50 },
  rr: { low: 8, high: 30 }
}

const LABEL = { hr: 'HR', abp: 'ART', spo2: 'SpO2', etco2: 'EtCO2', rr: 'RR' } as const

const MANUAL: Record<string, MonitorAlarm> = {
  crisis: { message: '緊急(確かめ用の文)', priority: 'crisis', key: 'spo2' },
  warning: { message: '警戒(確かめ用の文)', priority: 'warning', key: 'hr' },
  advisory: { message: '注意(確かめ用の文)', priority: 'advisory' }
}

function _num(form: HTMLFormElement, name: string): number {
  const input = form.elements.namedItem(name)
  return input instanceof HTMLInputElement ? Number(input.value) : 0
}

function _str(form: HTMLFormElement, name: string): string {
  const input = form.elements.namedItem(name)
  return input instanceof HTMLSelectElement || input instanceof HTMLInputElement ? input.value : ''
}

/** 上下限から作るアラーム(SpO2 85 % 未満・収縮期 70 未満は緊急、ほかは警戒) */
function _autoAlarms(frame: MonitorFrame): MonitorAlarm[] {
  return evaluateLimits(frame, LIMITS).map(v => {
    const crisis = (v.key === 'spo2' && v.value < 85) || (v.key === 'abp' && v.value < 70)
    const bound = v.bound === 'high' ? '上限' : '下限'
    return {
      message: `${LABEL[v.key as keyof typeof LABEL] ?? v.key} ${bound}`,
      priority: crisis ? 'crisis' : 'warning',
      key: v.key
    }
  })
}

/** 仮のカプノグラム(呼気で台形に上がり、吸気で 0)。本物はコアの点を渡す */
function _capno(tMs: number, rr: number, etco2: number): number {
  if (rr <= 0) return 0
  const period = 60000 / rr
  const f = (tMs % period) / period
  if (f < 0.4) return 0
  if (f < 0.48) return etco2 * 0.85 * ((f - 0.4) / 0.08)
  if (f < 0.92) return etco2 * (0.85 + 0.15 * ((f - 0.48) / 0.44))
  return etco2 * (1 - (f - 0.92) / 0.08)
}

export async function startMonitorDev(root: HTMLElement): Promise<void> {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-monitor-canvas]')!
  const form = root.querySelector<HTMLFormElement>('[data-monitor-form]')!
  const sound = new MonitorAlarmSound()
  const configOf = (): MonitorConfig => {
    const choice = _str(form, 'layout')
    const compact = choice === 'compact' || (choice === 'auto' && root.clientWidth < 768)
    return { ...defaultMonitorConfig(compact ? 'compact' : 'wide'), limits: LIMITS }
  }
  const sizeOf = (config: MonitorConfig) => {
    const width = Math.max(320, Math.floor(canvas.parentElement!.clientWidth))
    return { width, height: Math.round(width * (config.layout === 'compact' ? 0.62 : 0.44)) }
  }
  let config = configOf()
  const size = sizeOf(config)
  const { app, monitor, resize } = await createMonitorApp(canvas, { config, ...size, seed: 42 })
  const fit = () => {
    config = configOf()
    monitor.setConfig(config)
    const next = sizeOf(config)
    resize(next.width, next.height)
  }
  const read = (): MonitorFrame => {
    const sys = _num(form, 'sys')
    const dia = Math.min(_num(form, 'dia'), sys - 5)
    const frame: MonitorFrame = {
      hr: _num(form, 'hr'),
      abp: { sys, dia, mean: Math.round(dia + (sys - dia) / 3) },
      spo2: _num(form, 'spo2'),
      etco2: _num(form, 'etco2'),
      rr: _num(form, 'rr'),
      alarms: []
    }
    const mode = _str(form, 'alarm')
    const manual = MANUAL[mode]
    frame.alarms = mode === 'auto' ? _autoAlarms(frame) : manual ? [manual] : []
    for (const output of root.querySelectorAll<HTMLOutputElement>('output[data-for]')) {
      output.value = _str(form, output.dataset.for ?? '')
    }
    return frame
  }
  let frame = read()
  const apply = () => {
    frame = read()
    monitor.update(frame)
    const top = topAlarmOf(frame.alarms)?.priority ?? null
    sound.play(top)
    monitor.setSilenced(!sound.enabled && frame.alarms.length > 0)
  }
  form.addEventListener('input', apply)
  form.addEventListener('change', event => {
    const target = event.target
    if (target instanceof HTMLInputElement && target.name === 'sound')
      sound.setEnabled(target.checked)
    if (target instanceof HTMLSelectElement && target.name === 'layout') fit()
    apply()
  })
  window.addEventListener('resize', fit)
  let co2Ms = 0
  app.ticker.add(ticker => {
    const ms = ticker.deltaMS * Number(_str(form, 'speed') || '1')
    if (ms <= 0) return
    monitor.setThoracicMmHg(
      _num(form, 'swing') *
        Math.max(0, Math.sin((monitor.clockMs / 60000) * frame.rr! * 2 * Math.PI))
    )
    const count = Math.floor((co2Ms + ms) / 10) - Math.floor(co2Ms / 10)
    const samples = Array.from({ length: count }, (_, i) =>
      _capno(Math.floor(co2Ms / 10 + i + 1) * 10, frame.rr ?? 0, frame.etco2 ?? 0)
    )
    co2Ms += ms
    if (samples.length) monitor.pushSamples('co2', samples, 10)
    monitor.advance(ms)
  })
  fit()
  apply()
}
