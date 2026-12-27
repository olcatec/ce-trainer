<script setup lang="ts">
/**
 * 結果の項目ごとの行(共通の ResultItem)。症例は所見の 3 問・目標・行うべき操作・時間、基礎の課題は問いと時間。
 * 終えた後なので、正しい答えも出す。目標は帯の棒(範囲と終えたときの値の印)、基礎の課題の問いには答えたときの波形を添える
 */
import { computed } from 'vue'
import GaugeBar from '@/components/pacemaker/result/GaugeBar.vue'
import ResultItem from '@/components/pacemaker/result/ResultItem.vue'
import { useT } from '@/i18n'
import { clock } from '@/sim/ventilator/screen/format'
import {
  ASYNCHRONY_OPTIONS,
  LOCATION_OPTIONS,
  optionLabel,
  PROBLEM_OPTIONS
} from '@/sim/ventilator/findingsOptions'
import type { VentJudgment } from '@/sim/ventilator/judge'
import { formatChoiceValue } from '@/sim/ventilator/resultFormat'
import type { VentScenarioDoc } from '@/sim/ventilator/scenarioDoc'
import { actionLabel, formatTargetValue, TARGET_SPECS } from '@/sim/ventilator/scoreLabels'
import type { TargetValue } from '@/sim/ventilator/rubric'
import type { WaveSnapshot } from '@/sim/ventilator/waveCapture'
import { sharedScales } from './resultWaves'
import { targetBounds, targetGauge, type TargetGauge } from './targetGauge'
import VentWaveFigure from './VentWaveFigure.vue'

const props = withDefaults(
  defineProps<{
    judgment: VentJudgment
    doc: VentScenarioDoc
    /** 基礎の課題の問いの番号(0 から)→ 答えたときの波形 */
    questionWaves?: Record<number, WaveSnapshot>
  }>(),
  { questionWaves: () => ({}) }
)
const t = useT()

interface Row {
  id: string
  ok: boolean
  neutral: boolean
  title: string
  status: string
  detail: string
  gauge?: { bar: TargetGauge; label: string } | null
  wave?: WaveSnapshot | null
}

const mark = (ok: boolean) => (ok ? t('正解') : t('不正解'))
const met = (ok: boolean) => (ok ? t('達成') : t('未達成'))

/** 選んだ id の名前を並べる(1 つの id も配列にして渡す) */
const _list = (options: typeof PROBLEM_OPTIONS, ids: string[] | null) =>
  ids === null || ids.length === 0 ? '—' : ids.map(id => optionLabel(options, id, t)).join('・')
const _one = (id: string | null) => (id === null ? null : [id])

const findingRows = computed<Row[]>(() => {
  const findings = props.judgment.findings
  if (!findings) return []
  const { location, problems, asynchrony } = findings
  const parts = [
    [
      'location',
      t('問 1 病態の場所'),
      location.ok,
      LOCATION_OPTIONS,
      _one(location.yours),
      _one(location.truth)
    ],
    ['problems', t('問 2 問題点'), problems.ok, PROBLEM_OPTIONS, problems.yours, problems.truth],
    [
      'asynchrony',
      t('問 3 非同調'),
      asynchrony.ok,
      ASYNCHRONY_OPTIONS,
      asynchrony.yours,
      asynchrony.truth
    ]
  ] as const
  return parts.map(([id, title, ok, options, yours, truth]) => ({
    id: `finding-${id}`,
    ok,
    neutral: !findings.answered,
    title,
    status: findings.answered ? mark(ok) : t('未回答'),
    detail: t('あなたの答え {yours}(正解 {truth})', {
      yours: _list(options, yours),
      truth: _list(options, truth)
    })
  }))
})

function _targetText(name: string, target: TargetValue): string {
  // 不正な形の目標(満たさない扱い)は値を出さない
  if (target === null) return '—'
  if (!Array.isArray(target)) {
    const bound = props.judgment.targets.find(item => item.name === name)?.bound
    const value = formatTargetValue(name, target)
    return bound === 'min' ? t('{min} 以上', { min: value }) : t('{max} 以下', { max: value })
  }
  const [low, high] = target
  // SpO2 100 % は上限なし(高くても問題にしない)なので「以上」で出す
  if (name === 'spo2_permil' && high !== null && high >= 1000 && low !== null)
    return t('{min} 以上', { min: formatTargetValue(name, low) })
  return `${low === null ? '' : formatTargetValue(name, low)}〜${high === null ? '' : formatTargetValue(name, high)}`
}

const targetRows = computed<Row[]>(() =>
  props.judgment.targets.map(target => {
    const bounds = targetBounds(target.name, target.target, target.bound)
    const actual = target.actual === null ? '—' : formatTargetValue(target.name, target.actual)
    return {
      id: `target-${target.name}`,
      ok: target.ok,
      neutral: false,
      title: TARGET_SPECS[target.name] ? t(TARGET_SPECS[target.name]!.label) : target.name,
      status: met(target.ok),
      // 棒にできれば値は棒の印に出し、文は目標だけにする
      detail: bounds
        ? t('目標 {target}', { target: _targetText(target.name, target.target) })
        : t('終えたときの値 {actual}(目標 {target})', {
            actual,
            target: _targetText(target.name, target.target)
          }),
      gauge: bounds
        ? {
            bar: targetGauge(bounds, target.actual, {
              low: t('低い'),
              ok: t('目標'),
              high: t('高い')
            }),
            label: actual
          }
        : null
    }
  })
)

const actionRows = computed<Row[]>(() =>
  props.judgment.actions
    .filter(item => item.action !== 'answer_findings')
    .map(item => {
      const label = actionLabel(item.action)
      return {
        id: `action-${item.action.replaceAll(':', '-')}`,
        ok: item.ok,
        neutral: false,
        title: label.prefix ? `${t(label.prefix)}: ${t(label.label)}` : t(label.label),
        status: item.ok ? t('した') : t('していない'),
        detail: ''
      }
    })
)

function _answerText(index: number, ids: string[], value: number | null, scale: number | null) {
  if (value !== null) return formatChoiceValue(value, scale)
  const choices = props.doc.questions[index]?.choices ?? []
  return ids.length === 0
    ? '—'
    : ids.map(id => choices.find(choice => choice.id === id)?.text ?? id).join('・')
}

const questionRows = computed<Row[]>(() =>
  props.judgment.questions.map(question => {
    const doc = props.doc.questions[question.index]
    const action = (question.kind ?? doc?.type) === 'action'
    return {
      id: `question-${question.index + 1}`,
      ok: question.ok,
      neutral: !question.answered,
      title: `${t('問 {n}', { n: question.index + 1 })} ${doc?.text ?? ''}`,
      status: question.answered ? mark(question.ok) : t('未回答'),
      wave: props.questionWaves[question.index] ?? null,
      detail: action
        ? question.ok
          ? t('操作と結果を確かめました。')
          : t('「できた」の時点で、求めた操作や結果になっていませんでした。')
        : t('あなたの答え {yours}(正解 {truth})', {
            yours: _answerText(
              question.index,
              question.picked,
              question.pickedValue,
              question.scale
            ),
            truth: _answerText(
              question.index,
              question.correctChoices,
              question.correctValue,
              question.scale
            )
          })
    }
  })
)

const timeRow = computed<Row | null>(() => {
  const judgment = props.judgment
  const time = judgment.time
  if (time.limitMs === null) return null
  // 時間の点は、時間内で、かつ症例は目標をすべて満たした・課題はすべて答えたときだけ(点と星の gamification.ts と同じ)
  const earned =
    judgment.kind === 'drill'
      ? judgment.questions.every(question => question.answered)
      : judgment.targetsMet
  const finished = time.finishedMs === null ? '—' : clock(time.finishedMs)
  const counted = time.countedMs === null ? '—' : clock(time.countedMs)
  return {
    id: 'time',
    ok: time.ok === true && earned,
    neutral: false,
    title: t('時間内に終える'),
    status: !time.ok
      ? t('時間を過ぎた')
      : earned
        ? t('時間内')
        : judgment.kind === 'drill'
          ? t('時間内(答えていない問いがあるので点なし)')
          : t('時間内(目標を満たしていないので点なし)'),
    detail:
      time.waitMs > 0
        ? t(
            'かかった時間 {counted}(終えた時刻 {finished} から検査・点検の待ち {wait} を除く。目安 {limit})',
            {
              counted,
              finished,
              wait: clock(time.waitMs),
              limit: clock(time.limitMs)
            }
          )
        : t('終えた時刻 {finished}(目安 {limit})', { finished, limit: clock(time.limitMs) })
  }
})

const sections = computed(() =>
  [
    { id: 'findings', title: t('所見の答え合わせ'), rows: findingRows.value },
    { id: 'questions', title: t('問いの答え合わせ'), rows: questionRows.value },
    { id: 'targets', title: t('目標(終えたときの患者と設定)'), rows: targetRows.value },
    { id: 'actions', title: t('行うべき操作'), rows: actionRows.value },
    { id: 'time', title: t('時間'), rows: timeRow.value ? [timeRow.value] : [] }
  ].filter(section => section.rows.length > 0)
)
</script>

<template>
  <div class="space-y-4">
    <section v-for="section in sections" :key="section.id" class="space-y-2">
      <h3 class="text-sm font-bold text-slate-700">{{ section.title }}</h3>
      <p
        v-if="section.id === 'findings' && judgment.findings && !judgment.findings.answered"
        class="text-sm text-slate-500"
      >
        {{ t('所見を答えなかったので、所見の点になりません。') }}
      </p>
      <ResultItem
        v-for="row in section.rows"
        :id="`vent-${row.id}`"
        :key="row.id"
        :ok="row.ok"
        :neutral="row.neutral"
        :title="row.title"
        :status="row.status"
      >
        <GaugeBar
          v-if="row.gauge"
          :max="row.gauge.bar.max"
          :segments="row.gauge.bar.segments"
          :value="row.gauge.bar.value"
          :value-label="row.gauge.label"
          :ok="row.ok"
        />
        <p
          v-if="row.detail"
          class="text-sm text-slate-700"
          :class="row.gauge ? 'mt-1 text-xs' : ''"
        >
          {{ row.detail }}
        </p>
        <figure v-if="row.wave" class="mt-2" :data-testid="`vent-result-qwave-${row.id}`">
          <figcaption class="mb-1 text-xs text-slate-500">
            {{ t('答えたときの波形({at})', { at: clock(row.wave.atMs) }) }}
          </figcaption>
          <VentWaveFigure :snapshot="row.wave" :scales="sharedScales([row.wave])" compact />
        </figure>
      </ResultItem>
    </section>
  </div>
</template>
