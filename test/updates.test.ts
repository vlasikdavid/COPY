import { afterEach, describe, expect, it, vi } from 'vitest'
import { newer, Updates } from '../src/main/updates'

afterEach(() => vi.unstubAllGlobals())
const answer = (status: number, body: unknown = {}): void => { vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status })) }

describe('оновлення', () => {
  it('порівнює версії як числа', () => {
    expect([newer('0.10.0', '0.9.9'), newer('v1.0', '0.9'), newer('0.7.0', '0.7.0'), newer('0.6.9', '0.7.0'), newer('0.7', '0.7.0'), newer('nightly', '0.7.0')]).toEqual([true, true, false, false, false, false])
  })
  it('Mac: нова версія, немає випусків, немає зв’язку', async () => {
    const u = new Updates('0.7.0', false, () => {})
    answer(200, { tag_name: 'v0.8.0' })
    expect(await u.check()).toEqual({ status: 'available', version: '0.8.0' })
    answer(404)
    expect(await u.check()).toEqual({ status: 'none' })
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    expect(await u.check(true)).toEqual({ status: 'idle' })
    expect((await u.check()).status).toBe('error')
  })
})
