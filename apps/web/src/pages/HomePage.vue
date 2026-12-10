<script setup lang="ts">
import DisclaimerBanner from '@/components/DisclaimerBanner.vue'
import { type MessageKey, useT } from '@/i18n'
import { SIMULATORS, type SimulatorStatus } from '@/simulators'

const t = useT()

const _STATUS_LABEL = { open: '公開中', dev: '開発中', planned: '予定' } as const satisfies Record<
  SimulatorStatus,
  MessageKey
>
</script>

<template>
  <q-page padding class="tw:mx-auto tw:max-w-5xl">
    <h1 class="text-h5 text-weight-bold q-mt-md q-mb-sm">
      {{ t('臨床工学技士の学習シミュレータ') }}
    </h1>
    <p class="text-body1 text-grey-8">
      {{ t('実機や患者に触れずに、手技の判断を繰り返し練習できます。') }}
    </p>
    <DisclaimerBanner class="q-mb-lg" />

    <div class="row q-col-gutter-md">
      <div v-for="sim in SIMULATORS" :key="sim.id" class="col-12 col-md-4">
        <q-card flat bordered class="column full-height" :data-testid="`sim-card-${sim.id}`">
          <q-card-section class="col">
            <div class="row items-center no-wrap q-mb-sm">
              <q-icon :name="sim.icon" size="32px" color="teal-8" class="q-mr-sm" />
              <div class="text-subtitle1 text-weight-bold">{{ t(sim.title) }}</div>
            </div>
            <q-chip
              dense
              square
              :color="sim.status === 'planned' ? 'grey-3' : 'teal-1'"
              :text-color="sim.status === 'planned' ? 'grey-8' : 'teal-10'"
              class="q-ml-none"
            >
              {{ t(_STATUS_LABEL[sim.status]) }}
            </q-chip>
            <div class="text-caption text-grey-7 q-mt-sm">{{ t(sim.audience) }}</div>
            <p class="text-body2 q-mt-sm q-mb-none">{{ t(sim.summary) }}</p>
          </q-card-section>
          <q-card-actions v-if="sim.route" align="right">
            <q-btn
              unelevated
              no-caps
              color="teal-8"
              :to="sim.route"
              :label="t('開く')"
              :data-testid="`sim-open-${sim.id}`"
            />
          </q-card-actions>
        </q-card>
      </div>
    </div>
  </q-page>
</template>
