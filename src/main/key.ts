import { safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

/**
 * Ключ сервісу. Його шифрує система (Keychain на Mac, DPAPI на Windows). Якщо шифрування немає, він живе лише до закриття.
 * Після оновлення macOS може спитати пароль до Keychain і зупинити програму до відповіді.
 * Тому читаємо ключ лише тоді, коли він справді потрібен, а не до появи вікна.
 */
export class KeyFile {
  private value: string | null = null
  private read = false

  constructor(private file: string) {}

  has(): boolean {
    return this.read ? !!this.value : existsSync(this.file)
  }

  get(): string | null {
    if (this.read) return this.value
    this.read = true
    try {
      if (existsSync(this.file)) this.value = safeStorage.decryptString(readFileSync(this.file))
    } catch (e) {
      console.error('Не вдалося розшифрувати ключ', e)
    }
    return this.value
  }

  /** Порожній рядок видаляє ключ. stored: false означає, що ключ лише в пам'яті. */
  set(key: string): { stored: boolean } {
    this.read = true
    this.value = String(key).trim() || null
    if (this.value && safeStorage.isEncryptionAvailable()) {
      writeFileSync(this.file, safeStorage.encryptString(this.value), { mode: 0o600 })
      return { stored: true }
    }
    rmSync(this.file, { force: true })
    return { stored: false }
  }
}
