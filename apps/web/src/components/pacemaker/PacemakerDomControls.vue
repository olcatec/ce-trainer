<script setup lang="ts">
/**
 * キャンバスの外の操作(キーボード・読み上げ・自動テスト用)。ふだんは見えず、フォーカスが入ると出る。
 * キャンバスの中のボタンと同じ操作を、同じ口(画面と ScreenActions)から呼ぶ。
 */
import { useT, type MessageKey } from '@/i18n'
import { PAPER_SPEEDS } from '@/sim/pacemaker/screen/speeds'
import type { ScreenActions } from '@/sim/pacemaker/screen/actions'
import type { PacemakerScreen } from '@/sim/pacemaker/screen/PacemakerScreen'
import type { Chamber, View } from '@/sim/pacemaker/types'

const props = defineProps<{
  /** 機器の画面。まだ作っていなければ null */
  screen: () => PacemakerScreen | null
  actions: ScreenActions
  view: View | null
  paused: boolean
  /** ペーパースピード(mm/s)。actions.setPaperSpeed があるときに選べる */
  paperSpeed?: number
  /** 閾値・波高のテストの操作を出さない(バーチャルペースメーカプログラマ) */
  noTests?: boolean
  /** 設定の画面を開くボタンの文言(キャンバスの中のボタンに合わせる) */
  paramsLabel?: MessageKey
}>()

const t = useT()

type Target = 'interrogate' | 'home' | 'params' | `${'test' | 'sensing'}-${Chamber}`

/** 機器の画面を切り替える */
function navigate(target: Target): void {
  const screen = props.screen()
  if (!screen) return
  if (target === 'interrogate') screen.interrogate()
  else if (target === 'home') screen.goHome()
  else if (target === 'params') screen.openParams()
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
</script>

<template>
  <div
    class="sr-only mt-2 flex flex-wrap gap-2 focus-within:not-sr-only"
    role="group"
    :aria-label="t('キャンバスの操作(キーボード・読み上げ用)')"
  >
    <button type="button" data-testid="pm-dom-interrogate" @click="navigate('interrogate')">
      {{ t('インテロゲート') }}
    </button>
    <template
      v-for="chamber in noTests ? [] : view?.has_a_lead ? (['a', 'v'] as const) : (['v'] as const)"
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
    <button type="button" data-testid="pm-dom-patient" @click="actions.openPatient()">
      {{ t('患者') }}
    </button>
    <button type="button" data-testid="pm-dom-open-episodes" @click="screen()?.openEpisodes(0)">
      {{ t('エピソード一覧') }}
    </button>
    <button type="button" data-testid="pm-dom-open-params" @click="navigate('params')">
      {{ t(paramsLabel ?? '設定を変える') }}
    </button>
    <button type="button" data-testid="pm-dom-home" @click="navigate('home')">
      {{ t('ホームへ戻る') }}
    </button>
    <template v-if="!noTests">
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
    </template>
    <button type="button" data-testid="pm-dom-freeze" @click="screen()?.toggleFreeze()">
      {{ t('フリーズ') }}
    </button>
    <button type="button" data-testid="pm-dom-pause" @click="screen()?.togglePause()">
      {{ paused ? t('再開') : t('一時停止') }}
    </button>
    <template v-if="actions.setPaperSpeed">
      <select
        :value="paperSpeed"
        :aria-label="t('ペーパースピード')"
        data-testid="pm-dom-paper-speed"
        @change="actions.setPaperSpeed(Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-for="item in PAPER_SPEEDS" :key="item.value" :value="item.value">
          {{ item.label }}
        </option>
      </select>
      <button
        v-if="actions.openScreenScale"
        type="button"
        data-testid="pm-dom-scale"
        @click="actions.openScreenScale()"
      >
        {{ t('縮尺を合わせる') }}
      </button>
    </template>
    <button
      v-if="actions.finish"
      type="button"
      data-testid="pm-dom-finish"
      @click="actions.finish()"
    >
      {{ t('チェックを終える') }}
    </button>
  </div>
</template>
