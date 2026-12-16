<script setup lang="ts">
/**
 * 「バーチャル冠動脈」の角度の選択肢(2026-12-16 オーナー決定: よく使うので押しやすく。
 * PC は画像の右の縦の列、スマホはジョイパッドの上の「角度」から開く)。
 * 選んだ病変がよく見える角度(★)を先に、よく使う角度(造影している冠動脈のもの)を後に並べる
 */
import { useT } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import { STANDARD_VIEWS } from '@/sim/cath/quiz/angleControl'
import type { RankedView } from '@/sim/cath/quiz/bestViews'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'

const props = withDefaults(
  defineProps<{
    best: readonly RankedView[]
    /** いまの角度(整数に丸めたもの) */
    shown: CarmAngles
    vessel: VesselName
    /** ボタンを並べる列の数 */
    columns?: 1 | 2
  }>(),
  { columns: 1 }
)
const emit = defineEmits<{ go: [next: CarmAngles & { vessel?: VesselName }] }>()
const t = useT()

const isAt = (next: CarmAngles) =>
  props.shown.lao === next.lao && props.shown.cranial === next.cranial
const button = (on: boolean, star = false) => [
  'font-num w-full rounded-lg px-2 py-2 text-left text-xs font-bold whitespace-nowrap transition',
  on
    ? 'bg-teal-500 text-white'
    : star
      ? 'bg-yellow-300/15 text-yellow-100 ring-1 ring-yellow-300/60 hover:bg-yellow-300/25'
      : 'bg-white/10 text-white/90 hover:bg-white/20'
]
</script>

<template>
  <div class="space-y-2" data-testid="cath-explore-views">
    <template v-if="best.length">
      <p class="text-[11px] font-bold text-white/70">{{ t('選んだ病変がよく見える角度') }}</p>
      <div :class="['grid gap-1', columns === 2 ? 'grid-cols-2' : 'grid-cols-1']">
        <button
          v-for="item in best"
          :key="`${item.vessel}${item.lao},${item.cranial}`"
          type="button"
          :class="button(isAt(item) && vessel === item.vessel, true)"
          :title="
            t('この形で病変がよく見える角度(病変の写る長さ {pct} %)', {
              pct: Math.round(item.foreshortening * 100)
            })
          "
          data-testid="cath-explore-best-view"
          @click="emit('go', item)"
        >
          ★ {{ angleLabel(item) }}
        </button>
      </div>
    </template>
    <p class="text-[11px] font-bold text-white/70">{{ t('よく使う角度') }}</p>
    <div :class="['grid gap-1', columns === 2 ? 'grid-cols-2' : 'grid-cols-1']">
      <button
        v-for="item in STANDARD_VIEWS[vessel]"
        :key="item.label"
        type="button"
        :class="button(isAt(item.angles))"
        :title="t(item.shows)"
        data-testid="cath-explore-standard-view"
        @click="emit('go', item.angles)"
      >
        {{ item.label }}
      </button>
    </div>
  </div>
</template>
