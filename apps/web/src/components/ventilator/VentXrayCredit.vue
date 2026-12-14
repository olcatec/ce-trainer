<script setup lang="ts">
/**
 * 胸部のレントゲンの素材の出典の表示(BodyParts3D は CC BY 4.0)。心カテマスターの components/cath/AnatomyCredit.astro と
 * 同じ形にする(英語の部分は配布元の指定の文のまま)。素材は sim/shared/xray/assets(NOTICE.md)
 */
import { useT } from '@/i18n'

const t = useT()
</script>

<template>
  <p class="text-xs text-slate-500" data-testid="vent-xray-credit">
    {{ t('胸椎・肋骨・胸骨・鎖骨・肩甲骨・気管・肺の血管の形:') }}
    <a
      href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/"
      class="underline"
      rel="noopener"
      target="_blank"
      >BodyParts3D</a
    >, © The Database Center for Life Science licensed under
    <a
      href="https://creativecommons.org/licenses/by/4.0/"
      class="underline"
      rel="noopener"
      target="_blank"
      >CC Attribution 4.0 International</a
    >
    {{ t('(座標の移動と、皮質の内側の面を足して使っています)') }}
  </p>
</template>
