import { spawn } from 'node:child_process'
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { closeOwner, lockOwner, ownerAnswers } from '../src/main/instance'

// На Windows замок влаштовано інакше: там програма лише показує пояснення.
describe.skipIf(process.platform === 'win32')('стара копія у фоні', () => {
  it('знаходить процес, розрізняє стару й нову, закриває стару', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'svitlo-i-'))
    expect(lockOwner(dir)).toBeNull()
    const old = spawn('sleep', ['60'])
    symlinkSync(`Mac-David.local-${old.pid}`, join(dir, 'SingletonLock'))
    expect(lockOwner(dir)).toBe(old.pid)
    expect(ownerAnswers(dir)).toBe(false)
    // Позначка від іншого процесу не робить стару копію новою
    writeFileSync(join(dir, 'instance.json'), JSON.stringify({ pid: process.pid }))
    expect(ownerAnswers(dir)).toBe(false)
    writeFileSync(join(dir, 'instance.json'), JSON.stringify({ pid: old.pid }))
    expect(ownerAnswers(dir)).toBe(true)
    expect(await closeOwner(old.pid!)).toBe(true)
    expect(lockOwner(dir)).toBeNull()
  })
})
