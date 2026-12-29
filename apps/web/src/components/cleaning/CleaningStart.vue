<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import {
  mdiChevronRight,
  mdiLightningBolt,
  mdiSprayBottle,
  mdiStarFourPoints,
  mdiTrophy
} from '@mdi/js'
import { loginAvailable } from '@/auth/oidc'
import type CleaningPlay from '@/components/cleaning/CleaningPlay.vue'
import CleaningStartRanking from '@/components/cleaning/CleaningStartRanking.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { cleaningAssets } from '@/sim/cleaning/assets'
import type { Rules } from '@/sim/cleaning/soil'
import type { Tip } from '@/sim/cleaning/tips'

defineProps<{ tips: Tip[]; rules: Rules }>()
const _ranking = loginAvailable() && import.meta.env.PUBLIC_CLEANING_BROWSER_ONLY !== '1'
const _choices = [
  { mode: 'rush', title: '返却ラッシュ', hint: '60秒で何台拭ける？', icon: mdiLightningBolt },
  {
    mode: 'normal',
    title: 'じっくりモード',
    hint: '時間を気にせず隅々まで拭こう',
    icon: mdiSprayBottle
  }
] as const
type Mode = (typeof _choices)[number]['mode']
const _mode = ref<Mode>()
const _game = shallowRef<typeof CleaningPlay>()
const _failed = ref(false)

async function _start(mode: Mode) {
  if (_mode.value) return
  _mode.value = mode
  _failed.value = false
  try {
    _game.value = (await import('@/components/cleaning/CleaningPlay.vue')).default
  } catch {
    _failed.value = true
    _mode.value = undefined
  }
}
function _reload() {
  window.location.reload()
}
</script>

<template>
  <component v-if="_game && _mode" :is="_game" :mode="_mode" :tips="tips" :rules="rules" />
  <section
    v-else
    data-testid="cleaning-start"
    data-sim-phase="intro"
    :aria-busy="!!_mode"
    class="relative isolate grid grid-cols-1 min-h-[calc(100svh-57px)] place-items-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_33%,#a1ffff_0%,#13c8ec_24%,#1162c9_52%,#1236a0_100%)] px-4 py-4 text-center text-white sm:px-6"
  >
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 -z-10 bg-[repeating-conic-gradient(from_6deg_at_50%_39%,#fff2_0deg_9deg,transparent_9deg_20deg)] mask-[radial-gradient(ellipse,#000_25%,transparent_76%)]"
    ></div>
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(#fff4_1px,transparent_1.5px)] bg-size-[12px_12px] mask-[linear-gradient(transparent_40%,black)]"
    ></div>
    <div aria-hidden="true" class="pointer-events-none absolute inset-0 -z-10 mx-auto max-w-6xl">
      <span
        v-for="position in [
          'top-[16%] -left-6 size-20 sm:left-[12%] sm:size-28',
          'top-[10%] left-[16%] size-5',
          'top-[12%] right-[12%] size-10',
          'top-[32%] -right-8 size-24 sm:right-[4%] sm:size-36',
          'top-[56%] right-[1%] size-9 sm:right-[17%]',
          'top-[57%] -left-5 size-12 sm:left-[8%]',
          'bottom-[7%] -left-12 size-32',
          'bottom-[4%] -right-8 size-24'
        ]"
        :key="position"
        :class="position"
        class="absolute rounded-full border border-white/60 bg-[radial-gradient(circle_at_28%_22%,#fffe_2%,#fff5_9%,transparent_25%,transparent_56%,#9effff9c_90%)] shadow-[inset_0_-4px_8px_#ffffff4d]"
      ></span>
    </div>

    <div
      class="grid w-full max-w-3xl grid-cols-1 items-center justify-items-center gap-x-4 gap-y-5 [@media(max-height:520px)_and_(min-width:540px)]:grid-cols-2"
    >
      <div class="flex flex-col items-center w-full min-w-0">
        <h1
          :aria-label="t('機器清拭マスター')"
          class="relative z-10 -rotate-3 -skew-x-6 whitespace-nowrap text-[clamp(1.875rem,10.6vw,5.25rem)] [@media(max-height:520px)_and_(min-width:540px)]:text-[min(5.7vw,11svh)] font-black leading-tight tracking-tighter drop-shadow-[0_0.055em_0_#073d95] [-webkit-text-stroke:0.16em_#073d95] [paint-order:stroke_fill]"
        >
          {{ t('機器清拭') }}<span class="text-yellow-300">{{ t('マスター') }}</span>
        </h1>
        <div
          aria-hidden="true"
          class="relative -mt-1 aspect-4/3 h-[min(66vw,clamp(6rem,52svh_-_11.75rem,21rem))] max-w-full [@media(max-height:520px)_and_(min-width:540px)]:h-[39svh] drop-shadow-[0_6px_0_#1774c3]"
        >
          <img
            :src="cleaningAssets['./models/preview.webp']"
            alt=""
            width="960"
            height="720"
            class="size-full rounded-b-[50%_25%] object-contain"
          />
          <SvgIcon
            :path="mdiStarFourPoints"
            class="absolute top-[27%] left-[5%] size-[18%] text-yellow-200 drop-shadow-sm motion-safe:animate-pulse"
          />
          <SvgIcon :path="mdiStarFourPoints" class="absolute top-[19%] left-[19%] size-[9%]" />
          <SvgIcon :path="mdiStarFourPoints" class="absolute top-[15%] right-[4%] size-[15%]" />
          <SvgIcon
            :path="mdiStarFourPoints"
            class="absolute top-[56%] right-[3%] size-[12%] text-yellow-200 motion-safe:animate-pulse"
          />
        </div>
        <div
          class="mt-4 font-bold text-white text-shadow-[0_1px_2px_#073684,0_2px_6px_#05347f] [@media(max-height:520px)_and_(min-width:540px)]:mt-2"
        >
          <p
            class="text-[clamp(1rem,4.9vw,1.625rem)] [@media(max-height:520px)_and_(min-width:540px)]:text-[clamp(0.875rem,2.6vw,1.125rem)]"
          >
            {{ t('汚れをなぞって、機器をピカピカに！') }}
          </p>
          <p
            class="mt-1 text-sm md:text-base [@media(max-height:520px)_and_(min-width:540px)]:text-xs"
          >
            {{ t('100%拭けたら、ピカピカ図鑑に登録！') }}
          </p>
        </div>
      </div>
      <div
        class="grid w-full max-w-sm gap-4 sm:max-w-none sm:grid-cols-2 sm:gap-5 [@media(max-height:520px)_and_(min-width:540px)]:grid-cols-1 [@media(max-height:360px)]:gap-3"
      >
        <button
          v-for="choice in _choices"
          :key="choice.mode"
          type="button"
          :data-testid="'start-' + choice.mode"
          :aria-label="t(choice.title)"
          :aria-describedby="
            choice.mode === 'rush' && _ranking ? 'hint-rush rush-ranking' : 'hint-' + choice.mode
          "
          :disabled="!!_mode"
          class="relative flex min-h-20 items-center gap-2 rounded-3xl border-[3px] border-white bg-linear-to-b px-3 py-3 text-left font-black text-ink-800 transition-transform enabled:hover:-translate-y-1 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white enabled:active:translate-y-1 md:min-h-24 md:px-4"
          :class="
            choice.mode === 'rush'
              ? 'from-yellow-200 via-yellow-300 to-amber-400 shadow-[0_5px_0_#c56a0b,0_10px_15px_#02388480]'
              : 'from-sim-100 via-sim-200 to-sim-300 shadow-[0_5px_0_#0588a0,0_10px_15px_#02388480]'
          "
          @click="_start(choice.mode)"
        >
          <span
            v-if="choice.mode === 'rush' && _ranking"
            id="rush-ranking"
            class="absolute -top-4 right-3 flex items-center gap-1 rounded-full border-2 border-yellow-200 bg-ink-800 px-3 py-0.5 text-xs font-bold text-white shadow-md md:text-sm"
          >
            <SvgIcon :path="mdiTrophy" :size="16" class="text-yellow-300" />
            {{ t('週間・歴代ランキングあり') }}
          </span>
          <span
            class="grid size-11 shrink-0 place-items-center rounded-full bg-white/90 shadow-sm md:size-14"
          >
            <SvgIcon
              :path="choice.icon"
              :size="32"
              :class="choice.mode === 'rush' ? 'text-orange-600' : 'text-sim-700'"
            />
          </span>
          <span class="flex-1">
            <span class="block text-[1.4rem] leading-tight sm:text-2xl">{{ t(choice.title) }}</span>
            <span :id="'hint-' + choice.mode" class="mt-1 block text-xs font-bold md:text-sm">{{
              _mode === choice.mode ? t('読み込み中…') : t(choice.hint)
            }}</span>
          </span>
          <SvgIcon :path="mdiChevronRight" :size="28" />
        </button>
        <CleaningStartRanking v-if="_ranking" :disabled="!!_mode" />
      </div>
      <span class="sr-only" role="status">{{ _mode ? t('読み込み中…') : '' }}</span>
      <p v-if="_failed" role="alert" class="col-span-full rounded-xl bg-ink-800 p-3 font-bold">
        {{ t('ゲームを読み込めませんでした。') }}
        <button class="ml-2 underline" @click="_reload">{{ t('再読み込み') }}</button>
      </p>
    </div>
  </section>
</template>
