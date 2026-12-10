<script setup lang="ts">
import { mdiSchoolOutline } from '@quasar/extras/mdi-v7'
import { useT } from '@/i18n'

const t = useT()
</script>

<template>
  <q-banner rounded class="bg-amber-1 text-grey-9" data-testid="disclaimer">
    <template #avatar>
      <q-icon :name="mdiSchoolOutline" color="amber-9" />
    </template>
    <div class="text-weight-medium">
      {{ t('教育用です。医療機器ではありません。診療の判断には使わないでください。') }}
    </div>
    <div class="text-caption">
      {{ t('特定のメーカー・製品の画面や動作を模したものではありません。') }}
    </div>
  </q-banner>
</template>
