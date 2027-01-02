import { onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { t } from '@/i18n'
import { INITIAL_SETTINGS, lungScenario } from '@/sim/ventilator/explore/breath'
import { LungHistory } from '@/sim/ventilator/explore/lungHistory'
import type { RunRequest, RunResult, SetVent } from '@/sim/ventilator/explore/lungRun'
import { STANDARD, selectLung } from '@/sim/ventilator/explore/presets'
import { visibleFields } from '@/sim/ventilator/screen/panelFields'
import { PanelModel } from '@/sim/ventilator/screen/panelModel'
import type { Command, FieldSpec, SettingsSpec, VentSettings } from '@/sim/ventilator/types'

export function useLungSimulation() {
  const selection = shallowRef(selectLung(STANDARD))
  const panel = shallowRef<PanelModel>()
  const confirmedFields = shallowRef<FieldSpec[]>([])
  const history = shallowRef<LungHistory>()
  const paused = ref(false)
  const busy = ref(true)
  const failed = ref(false)
  const applying = ref(false)
  let spec: SettingsSpec | undefined
  let defaults: SetVent | undefined
  let worker: Worker | undefined
  let delay: ReturnType<typeof setTimeout> | undefined
  let commit: { resolve: () => void; reject: (error: Error) => void } | undefined

  function speed(): void {
    if (busy.value || failed.value) return
    worker?.postMessage({
      type: 'speed',
      speed: paused.value || document.hidden ? 0 : 1
    } satisfies RunRequest)
  }

  function sync(settings: VentSettings): void {
    if (!spec) return
    panel.value?.sync({ settings, alarm_limits: {} })
    confirmedFields.value = visibleFields(spec, settings.mode, '')
  }

  function finish(error?: string): void {
    applying.value = false
    if (error === undefined) commit?.resolve()
    else commit?.reject(new Error(error || t('波形を計算できませんでした。')))
    commit = undefined
  }

  function fail(): void {
    worker?.terminate()
    worker = undefined
    busy.value = false
    failed.value = true
    finish('')
  }

  function receive({ data }: MessageEvent<RunResult>): void {
    switch (data.type) {
      case 'ready':
        spec = data.spec
        if (!defaults) {
          // コアが補った値も含め、最初の全設定を一括で戻せるようにする。
          defaults = { type: 'set_settings' }
          for (const [field, value] of Object.entries(data.settings)) {
            if (typeof value === 'number' || typeof value === 'string') defaults[field] = value
          }
        }
        panel.value ??= new PanelModel(spec, send)
        sync(data.settings)
        history.value = shallowReactive(new LungHistory(data))
        busy.value = false
        speed()
        break
      case 'frame':
        history.value?.push(data.frame)
        break
      case 'settings':
        if (data.error === undefined) {
          history.value?.confirm(data.settings, data.tick)
          sync(data.settings)
        }
        finish(data.error)
        break
      case 'failed':
        fail()
    }
  }

  function send(command: Command): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!worker || busy.value || commit || command.type !== 'set_settings')
        return reject(new Error(t('波形を計算中…')))
      commit = { resolve, reject }
      applying.value = true
      worker.postMessage(command satisfies RunRequest)
    })
  }

  async function reset(): Promise<void> {
    if (!defaults) return
    panel.value?.cancel()
    try {
      await send(defaults)
    } catch {
      fail()
    }
  }

  function start(): void {
    clearTimeout(delay)
    worker?.terminate()
    busy.value = true
    failed.value = false
    try {
      const next = new Worker(
        new URL('../../../sim/ventilator/explore/breathWorker.ts', import.meta.url),
        { type: 'module' }
      )
      worker = next
      next.onmessage = event => {
        if (worker === next) receive(event)
      }
      next.onerror = () => {
        if (worker === next) fail()
      }
      next.postMessage({
        type: 'init',
        scenario: lungScenario(selection.value.lung, history.value?.settings ?? INITIAL_SETTINGS)
      } satisfies RunRequest)
    } catch {
      fail()
    }
  }

  // 肺のモデルを入れ替えるときだけ初期化する。未確定の設定はパネルに残す。
  watch(selection, () => {
    worker?.terminate()
    worker = undefined
    busy.value = true
    failed.value = false
    clearTimeout(delay)
    delay = setTimeout(start, 90)
  })
  watch(paused, speed)
  onMounted(() => {
    paused.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.addEventListener('visibilitychange', speed)
    start()
  })
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', speed)
    clearTimeout(delay)
    worker?.terminate()
    worker = undefined
    finish('')
  })
  return {
    selection,
    panel,
    confirmedFields,
    history,
    paused,
    busy,
    failed,
    applying,
    start,
    reset
  }
}
