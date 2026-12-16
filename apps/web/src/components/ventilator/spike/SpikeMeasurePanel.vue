<script setup lang="ts">
/**
 * 描画の試作の計測の欄: 方式(既定の E・A・B と切り分けの C・D)・影・自動の切り替えを選び、fps と結果の文を出す。
 * 結果はコピーするか、欄を選んで写す(http で開いたスマホではクリップボードを使えないため)
 */
import { ref } from 'vue'
import { useT } from '@/i18n'
import type { SpikeMode } from '@/sim/ventilator/spike/spikeReport'

const props = defineProps<{
  text: string
  pixiFps: number
  threeFps: number
  pixiLost: boolean
}>()
const emit = defineEmits<{ reset: [] }>()
const mode = defineModel<SpikeMode>('mode', { required: true })
const autoSeconds = defineModel<number | null>('autoSeconds', { required: true })
const shadows = defineModel<boolean>('shadows', { required: true })

const t = useT()
const AUTO_CHOICES: Array<number | null> = [null, 5, 10, 30]
const output = ref<HTMLTextAreaElement | null>(null)
const copied = ref(false)
/** コピーした時点の結果(止めている間は欄を更新しない。選んで写せるように) */
const snapshot = ref<string | null>(null)

async function copy(): Promise<void> {
  snapshot.value = props.text
  try {
    await navigator.clipboard.writeText(props.text)
    copied.value = true
  } catch {
    // クリップボードを使えないときは、欄を選んでおく(長押しでコピーできる)
    output.value?.select()
  }
}

function resume(): void {
  snapshot.value = null
  copied.value = false
}
</script>

<template>
  <section class="text-sm" data-testid="vent-spike-measure">
    <fieldset class="rounded-xl border border-slate-300 p-3">
      <legend class="px-1 font-bold">{{ t('three.js の扱い') }}</legend>
      <label class="flex items-start gap-2">
        <input
          v-model="mode"
          type="radio"
          value="pixiCanvas"
          class="mt-1"
          data-testid="vent-spike-mode-pixi-canvas"
        />
        <span>{{
          t(
            'E(既定): 波形と操作パネルは PixiJS を canvas(2D)で描き、WebGL は three.js だけ。three.js は A と同じく作ったまま止める'
          )
        }}</span>
      </label>
      <label class="mt-1 flex items-start gap-2">
        <input
          v-model="mode"
          type="radio"
          value="keep"
          class="mt-1"
          data-testid="vent-spike-mode-keep"
        />
        <span>{{ t('A: 作ったまま、タブを離れたら描くのを止める') }}</span>
      </label>
      <label class="mt-1 flex items-start gap-2">
        <input
          v-model="mode"
          type="radio"
          value="discard"
          class="mt-1"
          data-testid="vent-spike-mode-discard"
        />
        <span>{{ t('B: タブを離れたら捨てる(forceContextLoss)、戻ったら作り直す') }}</span>
      </label>
      <label class="mt-1 flex items-start gap-2">
        <input
          v-model="mode"
          type="radio"
          value="threeOnly"
          class="mt-1"
          data-testid="vent-spike-mode-three-only"
        />
        <span>{{
          t('C(切り分け): PixiJS を止めて(destroy してキャンバスも外す)、three.js だけを作る')
        }}</span>
      </label>
      <label class="mt-1 flex items-start gap-2">
        <input
          v-model="mode"
          type="radio"
          value="pixiWebgl"
          class="mt-1"
          data-testid="vent-spike-mode-pixi-webgl"
        />
        <span>{{
          t('D(切り分け): PixiJS を WebGL に固定して作り直してから、three.js を作る')
        }}</span>
      </label>
      <label class="mt-2 flex items-start gap-2">
        <input v-model="shadows" type="checkbox" class="mt-1" data-testid="vent-spike-shadows" />
        <span>{{ t('three.js の影(shadowMap)を使う') }}</span>
      </label>
      <p class="mt-1 text-xs text-slate-500">{{ t('方式・影を変えると測り直します。') }}</p>
    </fieldset>
    <label class="mt-3 flex items-center gap-2">
      <span class="font-bold">{{ t('自動でタブを切り替える') }}</span>
      <select
        v-model="autoSeconds"
        class="rounded-lg border border-slate-300 bg-white px-2 py-1"
        data-testid="vent-spike-auto"
      >
        <option v-for="choice in AUTO_CHOICES" :key="String(choice)" :value="choice">
          {{ choice === null ? t('切') : t('{seconds} 秒ごと', { seconds: choice }) }}
        </option>
      </select>
    </label>
    <dl class="font-num mt-3 grid grid-cols-2 gap-2">
      <div class="rounded-lg bg-slate-100 p-2">
        <dt class="text-xs text-slate-500">PixiJS</dt>
        <dd class="text-2xl font-bold" data-testid="vent-spike-pixi-fps">{{ pixiFps }} fps</dd>
      </div>
      <div class="rounded-lg bg-slate-100 p-2">
        <dt class="text-xs text-slate-500">three.js</dt>
        <dd class="text-2xl font-bold" data-testid="vent-spike-three-fps">{{ threeFps }} fps</dd>
      </div>
    </dl>
    <p v-if="pixiLost" class="mt-2 text-red-700">
      {{ t('波形の画面のコンテキストを失いました。戻るのを待っています。') }}
    </p>
    <textarea
      ref="output"
      readonly
      rows="12"
      class="font-num mt-3 w-full rounded-lg bg-slate-100 p-3 text-xs leading-relaxed"
      data-testid="vent-spike-report"
      :value="snapshot ?? text"
    />
    <div class="mt-2 flex gap-2">
      <button
        type="button"
        class="rounded-lg bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800"
        @click="copy"
      >
        {{ copied ? t('コピーしました') : t('結果をコピー') }}
      </button>
      <button
        v-if="snapshot !== null"
        type="button"
        class="rounded-lg border border-slate-300 px-4 py-2 hover:bg-slate-50"
        @click="resume"
      >
        {{ t('最新の結果に戻す') }}
      </button>
      <button
        type="button"
        class="rounded-lg border border-slate-300 px-4 py-2 hover:bg-slate-50"
        @click="emit('reset')"
      >
        {{ t('測り直す') }}
      </button>
    </div>
  </section>
</template>
