<script setup lang="ts">
import DisclaimerBanner from '@/components/DisclaimerBanner.vue'
import { useT } from '@/i18n'
import { ISSUES_URL, OPERATOR, POLICY_SECTIONS, POLICY_UPDATED, REPOSITORY_URL } from '@/site'

const t = useT()
</script>

<template>
  <q-page padding class="tw:mx-auto tw:max-w-3xl">
    <h1 class="text-h5 text-weight-bold q-mt-md q-mb-md">{{ t('このサイトについて') }}</h1>

    <h2 class="text-subtitle1 text-weight-bold q-mb-sm">{{ t('利用上の注意') }}</h2>
    <DisclaimerBanner class="q-mb-sm" />

    <section v-for="section in POLICY_SECTIONS" :key="section.title" class="q-mt-lg">
      <h2 class="text-subtitle1 text-weight-bold q-mb-sm">{{ t(section.title) }}</h2>
      <ul class="text-body2 q-pl-lg q-my-none">
        <li v-for="item in section.items" :key="item" class="q-mb-xs">{{ t(item) }}</li>
      </ul>
    </section>

    <h2 class="text-subtitle1 text-weight-bold q-mt-lg q-mb-sm">{{ t('運営者・お問い合わせ') }}</h2>
    <p class="text-body2 q-mb-xs" data-testid="operator">{{ OPERATOR.name }}</p>
    <p class="text-body2 q-mb-xs">
      {{ t('お問い合わせ') }}:
      <a :href="`mailto:${OPERATOR.email}`">{{ OPERATOR.email }}</a>
    </p>
    <p class="text-body2">
      {{ t('不具合やモデルの誤りのご指摘は、GitHub の issue でも受け付けています。') }}
      <a :href="ISSUES_URL" target="_blank" rel="noopener">{{ ISSUES_URL }}</a>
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

    <p class="text-caption text-grey-7 q-mt-lg">
      {{ t('最終更新日: {date}', { date: POLICY_UPDATED }) }}
    </p>
  </q-page>
</template>
