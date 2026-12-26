import { categoryOf, progressOf } from '@/sim/cleaning/categories'
import { entry, type Collection } from '@/sim/cleaning/collection'
import type { Device } from '@/sim/cleaning/devices'
import type { RushReport } from '@/sim/cleaning/rush'

// 最後の作業中の台は部分点専用。確定済みの台だけを搬入順に集計する。
export function completedDevices(report: RushReport) {
  return report.rows
    .slice(0, report.completed)
    .filter(row => row.total > 0 && row.remaining === 0)
    .map(row => row.device)
}

// 図鑑のプレイ回数と最高率のみ。通常の累計、コンボ、5面タイムは更新しない。
export function collectRush(book: Collection, devices: readonly Device[]) {
  const next = { ...book }
  for (const id of devices) {
    next['plays_' + id] = entry(next, id).plays + 1
    next['rate_' + id] = 1000
  }
  return next
}

export function rushAwards(before: Collection, after: Collection, devices: readonly Device[]) {
  const added = [...new Set(devices)].filter(id => !entry(before, id).collected)
  const medals = [...new Set(added.map(categoryOf))].filter(
    name => progressOf(after, name).complete
  )
  return { added, medals }
}
