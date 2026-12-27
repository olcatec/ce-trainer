import { computed, ref, shallowRef } from 'vue'
import type { Direction } from '@/sim/cleaning/guidance'
import { coverage } from '@/sim/cleaning/gamification'
import type { MessageKey } from '@/i18n'
import type { Device } from '@/sim/cleaning/devices'
import type { Board } from '@/sim/cleaning/board'
import type { Soil } from '@/sim/cleaning/soil'
import type { Face } from '@/sim/cleaning/faces'
import { useGestureHint } from '@/sim/cleaning/useGestureHint'

export function useWork() {
  const device = ref<Device>('patient-monitor')
  const unit = ref(0)
  const area = ref<HTMLElement | null>(null)
  const preview = ref<HTMLCanvasElement | null>(null)
  const lens = ref<'left' | 'right'>()
  const direction = ref<Direction>()
  const viewpoint = ref<Face>('front')
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
  const vibration = ref(
    canVibrate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
  function buzz(perfect: boolean) {
    if (canVibrate && vibration.value) {
      try {
        navigator.vibrate(perfect ? [15, 32, 24] : 9)
      } catch {
        /* 端末の設定で使えない場合も操作を続ける */
      }
    }
  }
  const sound = ref(true),
    manual = ref(-1),
    agent = ref(-1),
    activeTool = ref(-1)
  const soil = shallowRef<Soil>()
  const gripLeft = ref<Board['gripLeft']>()
  const cleared = ref(false)
  const faces = shallowRef<Board['faces']>([])
  const topRemaining = computed(
    () =>
      faces.value.length > 0 &&
      faces.value.every(side =>
        side.face === 'top' ? !side.active && side.rate < 1000 : side.rate === 1000
      )
  )

  const time = ref(0),
    rate = ref(0),
    started = ref(false)
  const panel = ref<MessageKey>('画面と操作部')
  function track(touch: boolean, tool: number, x: number) {
    lens.value =
      !touch || tool < 0
        ? undefined
        : x > 0.18
          ? 'left'
          : x < -0.18
            ? 'right'
            : (lens.value ?? 'left')
    activeTool.value = tool
  }
  function guide(dir: Direction | undefined, face: Face) {
    direction.value = dir
    viewpoint.value = face
  }
  function sync(board: Board) {
    device.value = board.device
    unit.value = board.unit
    started.value = board.started
    const metrics = board.metrics
    rate.value = coverage(metrics)
    time.value = metrics.elapsedMs
    soil.value = board.soil
    gripLeft.value = board.gripLeft
    cleared.value = board.cleared
    panel.value = board.panel.label
    faces.value = board.faces
  }
  return {
    ...useGestureHint(),
    device,
    unit,
    area,
    preview,
    track,
    guide,
    viewpoint,
    lens,
    direction,
    canVibrate,
    vibration,
    buzz,
    sound,
    manual,
    agent,
    activeTool,
    soil,
    gripLeft,
    cleared,
    faces,
    topRemaining,
    time,
    rate,
    panel,
    started,
    sync
  }
}
