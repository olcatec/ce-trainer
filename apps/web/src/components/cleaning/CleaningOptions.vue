<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { GEAR } from '@/sim/cleaning/devices'
import { AGENTS, MATERIALS, STAIN_LABELS, treatment, type Soil } from '@/sim/cleaning/soil'

const props = defineProps<{ soil: Soil; count: number; canVibrate: boolean }>()
const vibration = defineModel<boolean>('vibration', { required: true })
const manual = defineModel<number>('manual', { required: true })
const agent = defineModel<number>('agent', { required: true })
const choice = computed(() => treatment(props.soil, agent.value))
const choices = computed(() => AGENTS.map((name, i) => ({ name, ...treatment(props.soil, i) })))
const current = computed(() => GEAR[manual.value])
const selectClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900'
</script>
<template>
  <label class="block text-sm font-bold"
    >{{ t('道具') }}
    <select data-testid="tool-choice" v-model="manual" :class="selectClass">
      <option :value="-1">{{ t('おまかせ') }}</option>
      <option v-for="(item, i) in GEAR" :key="item.name" :value="i" :disabled="count < item.at">
        {{ t(item.name) }}{{ count < item.at ? t('（{n}台で獲得）', { n: item.at }) : '' }}
      </option>
    </select>
  </label>

  <p class="mt-1.5 text-xs text-slate-600">
    {{ current ? t(current.detail) : t('面や縁に合わせて獲得済みの道具を持ち替えます。') }}
  </p>
  <label class="mt-4 block text-sm font-bold">
    {{ t('清掃剤（架空）') }}
    <select v-model="agent" :class="selectClass" data-testid="agent-choice">
      <option :value="-1">{{ t('おまかせ') }}</option>
      <option v-for="(item, i) in AGENTS" :key="item" :value="i">{{ t(item) }}</option>
    </select>
  </label>
  <p class="mt-1.5 text-xs leading-relaxed text-slate-600">
    {{ t('清掃剤は架空です。拭き取り率は消毒効果を示しません。') }}
  </p>
  <div class="mt-3 rounded-xl border border-sim-100 bg-sim-50/70 p-3 text-xs text-sim-950">
    <div class="flex justify-between gap-2 font-bold">
      <span>{{ t('ゲーム内の相性') }}</span>
      <span data-testid="agent-material"
        >{{ t(MATERIALS[soil.material]) }} · {{ t(STAIN_LABELS[soil.stain]) }}</span
      >
    </div>
    <ul class="my-2 divide-y divide-sim-900/10">
      <li
        v-for="(row, i) in choices"
        :key="row.name"
        class="flex items-center gap-2 py-2"
        :class="row.fallback ? 'text-slate-500' : 'text-slate-800'"
      >
        <span
          class="size-2.5 rounded-full border border-slate-500/40"
          :class="['bg-white', 'bg-amber-400', 'bg-fuchsia-400'][i]"
        ></span>
        <span :class="{ 'font-bold': choice.agent === i }">{{ t(row.name) }}</span>
        <span
          v-if="row.recommended === i"
          class="rounded-full bg-sim-700 px-2 py-0.5 text-[10px] text-white"
          >{{ t('おすすめ') }}</span
        >
        <span class="ml-auto">{{
          row.fallback ? t('ここでは使えません') : t('濃い跡は{n}回', { n: row.passes })
        }}</span>
      </li>
    </ul>
    <p
      v-if="choice.fallback"
      data-testid="fallback"
      class="font-bold leading-relaxed text-amber-900"
    >
      {{
        t('この部位では{agent}に切り替えます。指定は次の部位にも引き継ぎます。', {
          agent: t(AGENTS[choice.agent]!)
        })
      }}
    </p>
    <p v-else-if="agent < 0" class="leading-relaxed">
      {{ t('使える清掃剤の中から、汚れを落としやすいものを自動で選びます。') }}
    </p>
    <p v-else class="leading-relaxed">
      {{ t('選んだ清掃剤が使えない機器では、適合するものに自動で切り替えます。') }}
    </p>
  </div>
  <p class="mt-3 text-xs leading-relaxed text-slate-600">
    {{
      t(
        '清掃剤の相性と回数はゲーム用の設定です。実機では取扱説明書と施設の手順を確認してください。'
      )
    }}
  </p>
  <p class="mt-2 text-xs text-slate-600">
    {{
      t(
        '1本指で拭きます。2本指を動かすと回転し、指を広げると拡大、閉じると縮小します。回しながら大きさも変えられます。'
      )
    }}
  </p>
  <p class="mt-2 text-xs text-slate-600">
    {{ t('パソコンでは左ドラッグで拭き、右ボタンを押したまま動かすと回転できます。') }}
  </p>
  <label
    v-if="canVibrate"
    class="mt-3 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-bold"
  >
    <input type="checkbox" v-model="vibration" class="size-5 accent-sim-700" />
    {{ t('区画を拭き終えたら振動') }}
  </label>
</template>
