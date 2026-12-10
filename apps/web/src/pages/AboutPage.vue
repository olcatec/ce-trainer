<script setup lang="ts">
import DisclaimerBanner from '@/components/DisclaimerBanner.vue'
import { useT } from '@/i18n'
import { REPOSITORY_URL } from '@/simulators'

const t = useT()
</script>

<template>
  <q-page padding class="tw:mx-auto tw:max-w-3xl">
    <h1 class="text-h5 text-weight-bold q-mt-md q-mb-md">{{ t('このサイトについて') }}</h1>

    <h2 class="text-subtitle1 text-weight-bold q-mb-sm">{{ t('利用上の注意') }}</h2>
    <DisclaimerBanner class="q-mb-sm" />
    <p class="text-body2">
      {{ t('モデルは学習のために単純化しています。実際の機器・患者の反応とは異なります。') }}
    </p>

    <h2 class="text-subtitle1 text-weight-bold q-mt-lg q-mb-sm">{{ t('ライセンス') }}</h2>
    <p class="text-body2">
      {{ t('コードは GNU AGPL-3.0、シナリオと教材は CC BY-SA 4.0 で公開しています。') }}
    </p>
    <p class="text-body2">
      {{ t('ソースコード') }}:
      <a :href="REPOSITORY_URL" target="_blank" rel="noopener" data-testid="repository-link">
        {{ REPOSITORY_URL }}
      </a>
    </p>
  </q-page>
</template>
