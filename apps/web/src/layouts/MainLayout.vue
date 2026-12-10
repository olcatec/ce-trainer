<script setup lang="ts">
import { mdiInformationOutline } from '@quasar/extras/mdi-v7'
import { useT } from '@/i18n'

const t = useT()
</script>

<template>
  <q-layout view="hHh lpR fff">
    <q-header class="bg-blue-grey-10 text-white">
      <q-toolbar>
        <q-toolbar-title>
          <router-link to="/" class="text-white tw:no-underline" data-testid="home-link">
            {{ t('臨床工学技士の学習シミュレータ') }}
          </router-link>
        </q-toolbar-title>
        <q-btn
          flat
          dense
          no-caps
          to="/about"
          :icon="mdiInformationOutline"
          :label="t('このサイトについて')"
          data-testid="about-link"
        />
      </q-toolbar>
    </q-header>

    <q-page-container>
      <router-view />
    </q-page-container>

    <q-footer class="bg-grey-2 text-grey-8 q-pa-sm text-caption text-center">
      {{ t('教育用です。医療機器ではありません。診療の判断には使わないでください。') }}
    </q-footer>
  </q-layout>
</template>
