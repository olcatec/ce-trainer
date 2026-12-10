<script setup lang="ts">
import { useT } from '@/i18n'

const t = useT()
</script>

<template>
  <q-page padding class="column items-center justify-center text-center">
    <h1 class="text-h5 text-weight-bold">{{ t('ページが見つかりません') }}</h1>
    <q-btn unelevated no-caps color="teal-8" to="/" :label="t('ホームへ戻る')" />
  </q-page>
</template>
