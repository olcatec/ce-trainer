<script setup lang="ts">
import DisclaimerBanner from '@/components/DisclaimerBanner.vue'
import { useT } from '@/i18n'
import { loadScenarioIndex, type ScenarioEntry } from '@/scenarios/scenarioIndex'
import { onMounted, ref } from 'vue'

const t = useT()

const scenarios = ref<ScenarioEntry[]>([])
const loading = ref(true)
const failed = ref(false)

onMounted(async () => {
  try {
    scenarios.value = await loadScenarioIndex('pacemaker')
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <q-page padding class="tw:mx-auto tw:max-w-3xl">
    <h1 class="text-h5 text-weight-bold q-mt-md q-mb-sm">{{ t('ペースメーカープログラマ') }}</h1>
    <p class="text-body2 text-grey-8">
      {{
        t(
          '心内心電図から調律と問題点を見分け、閾値・波高のテストと設定の変更を練習します。症例は開くまで分かりません。'
        )
      }}
    </p>
    <DisclaimerBanner class="q-mb-lg" />

    <h2 class="text-subtitle1 text-weight-bold q-mb-sm">{{ t('シナリオ') }}</h2>
    <q-linear-progress v-if="loading" indeterminate color="teal-8" />
    <q-banner v-else-if="failed" rounded class="bg-red-1 text-red-10" data-testid="scenario-error">
      {{ t('シナリオを読み込めませんでした。') }}
    </q-banner>
    <p v-else-if="scenarios.length === 0" class="text-grey-7">
      {{ t('シナリオはまだありません。') }}
    </p>
    <q-list v-else bordered separator class="rounded-borders" data-testid="scenario-list">
      <q-item
        v-for="(scenario, index) in scenarios"
        :key="scenario.id"
        clickable
        :to="`/pacemaker/${scenario.id}`"
        :data-testid="`scenario-${scenario.id}`"
      >
        <q-item-section>
          <q-item-label class="text-weight-medium">{{
            t('症例 {number}', { number: index + 1 })
          }}</q-item-label>
          <q-item-label caption>{{ t('症例の内容は、終了するまで表示しません。') }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-item-label caption>{{
            t('版 {version}', { version: scenario.version })
          }}</q-item-label>
        </q-item-section>
      </q-item>
    </q-list>
  </q-page>
</template>
