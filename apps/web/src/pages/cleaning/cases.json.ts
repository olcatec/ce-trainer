import type { APIRoute } from 'astro'
import { t } from '@/i18n'
import { CLEANING_OPEN } from '@/simulators'
import { DEVICES, NAMES } from '@/sim/cleaning/devices'

export const GET: APIRoute = () =>
  Response.json(
    CLEANING_OPEN
      ? Object.fromEntries(DEVICES.map(device => [device, { diagnosis: t(NAMES[device]) }]))
      : {}
  )
