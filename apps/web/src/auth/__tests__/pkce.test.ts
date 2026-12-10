import { describe, expect, it } from 'vitest'
import { codeChallenge, randomToken } from '../pkce'

describe('pkce', () => {
  it('RFC 7636 の付録 B の例と同じ challenge を作る', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    expect(await codeChallenge(verifier)).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })

  it('randomToken は base64url で、毎回違う', () => {
    const a = randomToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(randomToken()).not.toBe(a)
  })
})
