/**
 * クイック判定で機器の設定を変えて確かめる(2026-12-21 オーナー決定: 答える前も結果でも・点は変えない)。
 * 「プログラム」で送った変更を見どころの初めに入れて録り直し、波形を差し替える。「元の設定に戻す」で最初の波形へ戻す
 */
import { computed, ref, shallowRef, type Ref } from 'vue'
import type { RecordingRequest } from '@/sim/pacemaker/episodes'
import type { SettingsChange, SimEvent, View } from '@/sim/pacemaker/types'

/** 録った波形(解説の波形と同じ形) */
export interface QuickRecording {
  samples: Float32Array
  events: SimEvent[]
  channels: number
}

export interface QuickClipState extends QuickRecording {
  fromTick: number
  activity: number
}

/** 見どころを録る指定に、変えた設定を初めに入れる(ほかの操作の前に効かせる) */
export function programmedRequest(
  base: RecordingRequest,
  change: SettingsChange
): RecordingRequest {
  if (Object.keys(change).length === 0) return base
  return {
    ...base,
    commands: [{ tick: 0, command: { type: 'program', ...change } }, ...base.commands]
  }
}

/** 変えた設定を、機器の表示(いまの設定)に重ねる */
export function programmedView(view: View, change: SettingsChange): View {
  if (Object.keys(change).length === 0) return view
  return { ...view, permanent: { ...view.permanent, ...change } }
}

export function useQuickProgram(
  original: Ref<QuickClipState | null>,
  request: Ref<RecordingRequest | null>,
  record: (request: RecordingRequest) => Promise<QuickRecording>
) {
  /** 送った変更(重ねて送れば合わせる) */
  const change = shallowRef<SettingsChange>({})
  const programmed = shallowRef<QuickClipState | null>(null)
  const busy = ref(false)
  const failed = ref(false)
  /** 録り直した回の番号(波形の部品を作り直す) */
  const revision = ref(0)
  let _generation = 0

  const clip = computed(() => programmed.value ?? original.value)
  const changed = computed(() => programmed.value !== null)

  async function program(next: SettingsChange): Promise<boolean> {
    const base = request.value
    const source = original.value
    if (!base || !source) return false
    const merged = { ...change.value, ...next }
    const generation = ++_generation
    busy.value = true
    failed.value = false
    try {
      const recording = await record(programmedRequest(base, merged))
      if (generation !== _generation) return false
      change.value = merged
      programmed.value = {
        samples: recording.samples,
        events: recording.events,
        channels: recording.channels,
        fromTick: source.fromTick,
        activity: source.activity
      }
      revision.value++
      return true
    } catch {
      if (generation === _generation) failed.value = true
      return false
    } finally {
      if (generation === _generation) busy.value = false
    }
  }

  function reset(): void {
    _generation++
    busy.value = false
    failed.value = false
    change.value = {}
    programmed.value = null
    revision.value++
  }

  return { clip, change, changed, busy, failed, revision, program, reset }
}
