import { computed, onUnmounted, shallowRef, shallowReactive } from 'vue'
import { useCollection } from '@/sim/cleaning/useCollection'
import { categoryOf, progressOf } from '@/sim/cleaning/categories'
import { rankAt } from '@/sim/cleaning/collection'
import type { ScoreResult } from '@/gamification/types'
import type { useRush } from '@/sim/cleaning/rush'
import type { useEvents } from '@/sim/cleaning/events'
import { REWARDS } from '@/sim/cleaning/devices'
import type { Tip } from '@/sim/cleaning/tips'
import type { Board } from '@/sim/cleaning/board'
import { PRINTS, printFor, ownsPrint, type Round } from '@/sim/cleaning/events'
import { t } from '@/i18n'
import {
  cleaningGamification,
  nextCombo,
  wideBonus,
  type Metrics
} from '@/sim/cleaning/gamification'

export type Result = Metrics & {
  added: boolean
  best: boolean
  score: ScoreResult
  tip: Tip
  seed: number
  draw: number
  combo: number
  boosted: boolean
  faces: Board['faces']
  treatments: Board['treatments']
}

export interface Notice {
  messages: string[]
  best: boolean
}

export function useResults() {
  const history = shallowRef(shallowReactive<Result[]>([]))
  const previous = computed(() => history.value.at(-1))
  const bonus = computed(() => wideBonus(previous.value?.combo ?? 0))
  const reward = shallowRef<Notice>()
  const collection = useCollection()
  // 直近の通常清拭とラッシュの登録を混ぜない。保存が遅れても表示対象を維持する。
  const lastNormal = shallowRef<Metrics>()
  function recordRush(report: Parameters<typeof collection.recordRush>[0]) {
    lastNormal.value = undefined
    collection.recordRush(report)
  }
  const additions = computed(() =>
    lastNormal.value
      ? previous.value?.added
        ? [lastNormal.value.device]
        : []
      : (collection.awards.value?.added ?? [])
  )

  let notice = 0
  function notify(messages: string[], best = false, duration = 2600) {
    window.clearTimeout(notice)
    reward.value = messages.length ? { messages, best } : undefined
    if (messages.length) notice = window.setTimeout(() => (reward.value = undefined), duration)
  }
  function save(board: Board, tip: Tip, draw: number, cartDay?: number, round?: Round) {
    if (round?.kind === 'hunt') return notify([t('見落とし発見！ きれいに拭けました')])
    const lastCart = round?.kind === 'cart' && round.step === 2
    const metrics = board.metrics
    const score = cleaningGamification.score(metrics)
    const combo = nextCombo(previous.value?.combo ?? 0, metrics)
    const unlock = cartDay && !ownsPrint(collection.book.value, printFor(cartDay))
    const { added, best, gainMs } = collection.record(metrics, score, combo, cartDay)
    lastNormal.value = metrics
    history.value.push({
      ...metrics,
      added,
      best,
      score,
      tip,
      combo,
      draw,
      boosted: board.boosted,
      seed: board.seed,
      faces: board.faces,
      treatments: board.treatments
    })
    const messages: string[] = []
    const n = collection.count.value
    if (cartDay)
      messages.push(
        unlock
          ? t('カート達成！ {name}のクロスを獲得', { name: t(PRINTS[printFor(cartDay)]!) })
          : t('今日の返却カート達成！')
      )
    else if (lastCart) messages.push(t('カート終了！ また挑戦できます'))
    if (combo) {
      const gift = REWARDS[n],
        rank = rankAt(n)
      if (rank.level > rankAt(n - 1).level)
        messages.push(t('Lv.{level} {title}', { level: rank.level, title: t(rank.title) }))
      if (gift) messages.push(t(gift))
    }
    if (added) {
      const name = categoryOf(metrics.device)
      if (progressOf(collection.book.value, name).complete)
        messages.push(t('「{name}」コンプリート！ メダル獲得', { name: t(name) }))
      else messages.push(t('ピカピカ図鑑に登録！'))
    } else if (best)
      messages.push(
        gainMs >= 100
          ? t('自己ベスト更新！ {n}秒短縮', { n: (Math.floor(gainMs / 100) / 10).toFixed(1) })
          : t('自己ベスト更新！')
      )
    notify(messages, best)
  }
  function finalize(
    board: Board,
    tip: Tip,
    draw: number,
    events: ReturnType<typeof useEvents>,
    rush: ReturnType<typeof useRush>
  ) {
    const round = events.current.value
    const day = events.advance(nextCombo(0, board.metrics) > 0)
    if (round?.kind === 'rush') {
      rush.complete({ ...board.metrics, tip })
      return round.step + 1
    }
    save(board, tip, draw, day, round)
    if (day) events.selected.value = undefined
    return round?.kind === 'hunt' ? 0 : previous.value?.combo
  }
  onUnmounted(() => window.clearTimeout(notice))
  return {
    ...collection,
    history,
    previous,
    bonus,
    reward,
    notify,
    finalize,
    lastNormal,
    additions,
    recordRush
  }
}
