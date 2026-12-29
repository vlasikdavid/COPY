import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseXml } from 'builder-util-runtime'
import { noReleases, Updates } from '../src/main/updates'
import { CHANGELOG, newer, whatsNew } from '../src/shared/changelog'
import { version } from '../package.json'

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
  it('Windows: порожня сторінка випусків не є збоєм зв’язку', () => {
    // Та сама перевірка, що в GitHubProvider з electron-updater
    let error: unknown
    try { parseXml('<feed><title>Release notes</title></feed>').element('entry', false, 'No published versions on GitHub') } catch (e) { error = e }
    expect(noReleases(error)).toBe(true)
    expect(noReleases(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe(false)
  })
})

describe('що нового', () => {
  it('є запис для цієї версії, обома мовами, найновіші перші', () => {
    expect(CHANGELOG[0].version).toBe(version)
    CHANGELOG.forEach((r, i) => {
      expect(r.changes.uk.length).toBeGreaterThan(0)
      expect(r.changes.en).toHaveLength(r.changes.uk.length)
      if (i) expect(newer(CHANGELOG[i - 1].version, r.version)).toBe(true)
    })
  })
  it('показує пропущені версії, а не лише останню', () => {
    expect(whatsNew('0.7.2', '0.7.4').map((r) => r.version)).toEqual(['0.7.4', '0.7.3'])
    expect(whatsNew('0.7.4', '0.7.4')).toEqual([])
    expect(whatsNew('', '0.7.4').map((r) => r.version)).toEqual(['0.7.4'])
    expect(whatsNew('0.7.4', '0.7.3')).toEqual([])
  })
})
