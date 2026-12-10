<script setup lang="ts">
/**
 * キャンバスの外の操作(キーボード・読み上げ・自動テスト用)。ふだんは見えず、フォーカスが入ると出る。
 * キャンバスの中のボタンと同じ操作を、同じ口(画面と ScreenActions)から呼ぶ。
 */
import { useT } from '@/i18n'
import { RHYTHM_QUESTIONS } from '@/sim/pacemaker/rhythmOptions'
import type { ScreenActions } from '@/sim/pacemaker/screen/actions'
import type { PacemakerScreen } from '@/sim/pacemaker/screen/PacemakerScreen'
import type { Chamber, Rhythm, View } from '@/sim/pacemaker/types'
import { reactive } from 'vue'

const props = defineProps<{
  /** 機器の画面。まだ作っていなければ null */
  screen: () => PacemakerScreen | null
  actions: ScreenActions
  view: View | null
  paused: boolean
}>()

const t = useT()

const rhythm = reactive<Partial<Rhythm>>({})

type Target = 'interrogate' | 'home' | 'params' | 'rhythm' | `${'test' | 'sensing'}-${Chamber}`

/** 機器の画面を切り替える */
function navigate(target: Target): void {
  const screen = props.screen()
  if (!screen) return
  if (target === 'interrogate') screen.interrogate()
  else if (target === 'home') screen.goHome()
  else if (target === 'params') screen.openParams()
  else if (target === 'rhythm') screen.openRhythm()
  else if (target.startsWith('test-')) screen.openTest(target.endsWith('a') ? 'a' : 'v')
  else screen.openSensing(target.endsWith('a') ? 'a' : 'v')
}

/** 閾値テストの画面を開いているときだけ始められる */
function startTest(): void {
  const screen = props.screen()
  if (screen?.stage === 'test') props.actions.startTest(screen.testParams())
}

function saveThreshold(): void {
  const screen = props.screen()
  if (screen?.stage === 'test')
    props.actions.report(screen.testParams().chamber, screen.reportValue())
}

function toggleSensing(): void {
  const screen = props.screen()
  if (screen?.stage !== 'sensing') return
  if (props.view?.sensing) props.actions.stopSensing()
  else props.actions.startSensing(screen.sensingParams())
}

function saveRhythm(): void {
  const { sinus, av_conduction, intrinsic_ventricular, problem } = rhythm
  if (sinus && av_conduction && intrinsic_ventricular && problem) {
    props.actions.reportRhythm({ sinus, av_conduction, intrinsic_ventricular, problem })
  }
}
</script>

<template>
  <div
    class="tw:sr-only tw:focus-within:not-sr-only q-gutter-sm q-mt-sm"
    role="group"
    :aria-label="t('キャンバスの操作(キーボード・読み上げ用)')"
  >
    <button type="button" data-testid="pm-dom-interrogate" @click="navigate('interrogate')">
      {{ t('インテロゲート') }}
    </button>
    <template
      v-for="chamber in view?.has_a_lead ? (['a', 'v'] as const) : (['v'] as const)"
      :key="chamber"
    >
      <button
        type="button"
        :data-testid="`pm-dom-open-${chamber}`"
        @click="navigate(`test-${chamber}`)"
      >
        {{ chamber === 'a' ? t('心房の閾値テスト') : t('心室の閾値テスト') }}
      </button>
      <button
        type="button"
        :data-testid="`pm-dom-sensing-${chamber}`"
        @click="navigate(`sensing-${chamber}`)"
      >
        {{ chamber === 'a' ? t('心房の波高テスト') : t('心室の波高テスト') }}
      </button>
    </template>
    <button type="button" data-testid="pm-dom-open-rhythm" @click="navigate('rhythm')">
      {{ t('所見を記録') }}
    </button>
    <button type="button" data-testid="pm-dom-open-params" @click="navigate('params')">
      {{ t('設定を変える') }}
    </button>
    <button type="button" data-testid="pm-dom-home" @click="navigate('home')">
      {{ t('ホームへ戻る') }}
    </button>
    <button type="button" data-testid="pm-dom-test-start" @click="startTest">
      {{ t('テスト開始') }}
    </button>
    <button type="button" data-testid="pm-dom-test-stop" @click="actions.stopTest()">
      {{ t('テスト停止') }}
    </button>
    <button type="button" data-testid="pm-dom-report" @click="saveThreshold">
      {{ t('閾値を保存') }}
    </button>
    <button type="button" data-testid="pm-dom-sensing-toggle" @click="toggleSensing">
      {{ view?.sensing ? t('テストを止める') : t('テスト開始') }}
    </button>
    <fieldset class="q-pa-sm">
      <legend>{{ t('所見の記録') }}</legend>
      <label v-for="question in RHYTHM_QUESTIONS" :key="question.key" class="q-mr-sm">
        {{ t(question.label) }}
        <select v-model="rhythm[question.key]" :data-testid="`pm-dom-rhythm-${question.key}`">
          <option v-for="option in question.options" :key="option.value" :value="option.value">
            {{ t(option.label) }}
          </option>
        </select>
      </label>
      <button type="button" data-testid="pm-dom-rhythm-save" @click="saveRhythm">
        {{ t('記録する') }}
      </button>
    </fieldset>
    <button type="button" data-testid="pm-dom-freeze" @click="screen()?.toggleFreeze()">
      {{ t('フリーズ') }}
    </button>
    <button type="button" data-testid="pm-dom-pause" @click="screen()?.togglePause()">
      {{ paused ? t('再開') : t('一時停止') }}
    </button>
    <button type="button" data-testid="pm-dom-finish" @click="actions.finish()">
      {{ t('終了して結果を見る') }}
    </button>
  </div>
</template>
