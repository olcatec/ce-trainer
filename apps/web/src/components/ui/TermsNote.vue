<script setup lang="ts">
/** ログイン・ランキング参加・送信のボタンの近くに出す、利用規約への案内(別のタブで開く。練習の途中の画面を失わないため) */
import { t } from '@/i18n'
</script>

<template>
  <p class="text-xs" data-testid="terms-note">
    <a href="/terms/" target="_blank" class="underline underline-offset-2">{{ t('利用規約') }}</a>{{
      t('に同意のうえ、ご利用ください。')
    }}
  </p>
</template>
