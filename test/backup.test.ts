import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readBackup, restoreBibles, writeBackup } from '../src/main/backup'
import { inCatalog, isWanted, isWantedBook } from '../src/shared/catalog'
import { defaultLibrary } from '../src/shared/defaults'
import { voiceCommand } from '../src/shared/spoken'

it('резервна копія повертає пісні й переклади, чужий файл відхиляється', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'svitlo-b-'))
  mkdirSync(join(dir, 'bibles'))
  writeFileSync(join(dir, 'bibles', 'own-abc.json'), JSON.stringify({ books: [] }))
  const file = join(dir, 'x.svitlo')
  await writeBackup(file, defaultLibrary, join(dir, 'bibles'))
  const copy = readBackup(file)
  expect(copy.library.songs).toEqual(defaultLibrary.songs)
  await restoreBibles(join(dir, 'new'), copy.bibles)
  expect(readdirSync(join(dir, 'new'))).toEqual(['own-abc.json'])
  writeFileSync(file, 'не архів')
  expect(() => readBackup(file)).toThrow('резервна копія')
})

it('наперед вибрано лише потрібні переклади й «Псалмоспіви»', () => {
  for (const f of ['UA_Kulish', 'UA_Turkonyak', 'UA_Gyzha', "cuv'23", 'UA_Ogienko', 'ubt2020', 'RU_RST', 'ua_derkatch', 'UA_Homenko']) expect(isWanted(f, ''), f).toBe(true)
  expect(isWanted('', 'Свята Біблія сучасною мовою')).toBe(true)
  expect(isWanted('', 'Турконяк 2022')).toBe(true)
  expect(isWanted('', 'Синодальний переклад')).toBe(true)
  expect(isWanted('', 'King James Version') || isWanted('PL_BT', 'Biblia Tysiąclecia')).toBe(false)
  expect(isWantedBook('psalm2000.vbm', 'ПСАЛМОСПІВИ 2000', 'uk')).toBe(true)
  // Український модуль зі словом «Синодальний» не є російським Синодальним перекладом
  expect(inCatalog('XX', 'Біблія (Синодальний переклад українською)', 'uk')).toBeUndefined()
  expect(inCatalog('XX', 'Библия (Синодальный перевод)', 'ru')?.key).toBe('synodal')
  for (const f of ['pv3055.vbm', 'p_s_ua.vbm', 'primirenie.vbm', 'sion.vbm', 'pvSovetCerkvei.vbm']) expect([isWantedBook(f, 'x', 'uk'), isWantedBook(f, 'x', 'ru')], f).toEqual([true, false])
  for (const f of ['englishworship.vbm', 'glory.vbm', 'lepel.vbm', 'bel.songs.vbm']) expect(isWantedBook(f, 'x', 'uk'), f).toBe(false)
  expect(isWantedBook('pv3300.vbm', 'Песнь возрождения', 'ru') || isWantedBook('psalm.vbm', 'Псалмы', 'ru')).toBe(false)
})

it('голосова команда лише окремою фразою', () => {
  expect(voiceCommand('Наступний слайд.')).toBe('next')
  expect(voiceCommand('Чорний екран')).toBe('black')
  expect(voiceCommand('І наступний слайд нашого життя')).toBeNull()
  expect(['наступний вірш', 'next verse', 'previous verse', 'show blank', 'kill live', 'прибери все'].map(voiceCommand)).toEqual(['next', 'next', 'prev', 'black', 'clearAll', 'clearAll'])
})
