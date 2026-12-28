import { readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'instance.json'
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Залишає позначку: ця копія вміє сама показати вікно, коли програму запускають удруге. */
export const markInstance = (dir: string): void => {
  try {
    writeFileSync(join(dir, FILE), JSON.stringify({ pid: process.pid }))
  } catch (e) {
    console.error(e)
  }
}

/** Процес, який тримає замок. На Mac і Linux Chromium записує його в SingletonLock як «комп'ютер-номер». */
export function lockOwner(dir: string): number | null {
  try {
    const pid = Number(/-(\d+)$/.exec(readlinkSync(join(dir, 'SingletonLock')))?.[1])
    return pid > 1 && pid !== process.pid && alive(pid) ? pid : null
  } catch {
    return null
  }
}

/** Версії до 0.3.1 на повторний запуск не відповідають, якщо їхнє вікно закрито. */
export function ownerAnswers(dir: string): boolean {
  try {
    const { pid } = JSON.parse(readFileSync(join(dir, FILE), 'utf8')) as { pid: number }
    return alive(pid) && (lockOwner(dir) ?? pid) === pid
  } catch {
    return false
  }
}

/** Просить стару копію завершитися: вона встигає дописати дані. false: не завершилася. */
export async function closeOwner(pid: number, ms = 8000): Promise<boolean> {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    return !alive(pid)
  }
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (!alive(pid)) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return !alive(pid)
}
