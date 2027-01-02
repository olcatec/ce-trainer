import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { EXTERNAL_TRANSMISSIONS } from '@/privacy'

/** CSP で許している外部の接続先 → プライバシーポリシー第5条の表の行(null は自社の MANAMED ID) */
const _HOSTS: Record<string, string | null> = {
  'identitytoolkit.googleapis.com': 'Firebase Authentication',
  'securetoken.googleapis.com': 'Firebase Authentication',
  'firestore.googleapis.com': 'Cloud Firestore・Cloud Functions',
  'asia-northeast1-ce-trainer-prod.cloudfunctions.net': 'Cloud Firestore・Cloud Functions',
  'asia-northeast1-ce-trainer-dev-6e2b8.cloudfunctions.net': 'Cloud Firestore・Cloud Functions',
  'content-firebaseappcheck.googleapis.com': 'Firebase App Check・reCAPTCHA Enterprise',
  'www.google.com': 'Firebase App Check・reCAPTCHA Enterprise',
  'recaptcha.google.com': 'Firebase App Check・reCAPTCHA Enterprise',
  'www.gstatic.com': 'Firebase App Check・reCAPTCHA Enterprise',
  '*.google-analytics.com': 'Google アナリティクス',
  '*.analytics.google.com': 'Google アナリティクス',
  '*.googletagmanager.com': 'Google アナリティクス',
  'manamed.jp': null,
  'manamed-test-user.web.app': null
}

it('CSP で許している外部の接続先は、すべてプライバシーポリシーの表にある', () => {
  const config = readFileSync(new URL('../../astro.config.mts', import.meta.url), 'utf8')
  const csp = config.slice(config.indexOf('csp: {'), config.indexOf('vite: {'))
  const hosts = [...new Set([...csp.matchAll(/https:\/\/([\w.*-]+)/g)].map(match => match[1]!))]
  expect(hosts.length).toBeGreaterThan(5)
  const services: string[] = EXTERNAL_TRANSMISSIONS.map(row => row.service)
  for (const host of hosts) {
    expect(Object.keys(_HOSTS), `${host} を src/privacy.ts の表とこの一覧に足す`).toContain(host)
    const service = _HOSTS[host]
    if (service) expect(services).toContain(service)
  }
})
