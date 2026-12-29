export type NotificationSound = {
  id: string
  name: string
  source: 'url' | 'file'
  url?: string
  blob?: Blob
  fileName?: string
}

const DATABASE_NAME = 'mira-notifications'
const STORE_NAME = 'sounds'
export const ACTIVE_NOTIFICATION_SOUND_KEY = 'mira-active-notification-sound'
export const ACTIVE_ERROR_NOTIFICATION_SOUND_KEY = 'mira-active-error-notification-sound'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开提示音存储'))
  })
}

export async function loadNotificationSounds(): Promise<NotificationSound[]> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    request.onsuccess = () => resolve(request.result as NotificationSound[])
    request.onerror = () => reject(request.error ?? new Error('无法读取提示音选项'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('读取提示音选项失败')) }
  })
}

export async function saveNotificationSound(sound: NotificationSound): Promise<void> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(sound)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('保存提示音失败')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('保存提示音失败')) }
  })
}

export async function deleteNotificationSound(id: string): Promise<void> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(id)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('删除提示音失败')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('删除提示音失败')) }
  })
}

export function playNotificationSound(sound: NotificationSound): HTMLAudioElement {
  const objectUrl = sound.blob ? URL.createObjectURL(sound.blob) : undefined
  const audio = new Audio(objectUrl ?? sound.url ?? '')
  const cleanup = () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }
  audio.addEventListener('ended', cleanup, { once: true })
  audio.addEventListener('error', cleanup, { once: true })
  void audio.play().catch(cleanup)
  return audio
}

/** Plays a short built-in alert tone without requiring an imported audio file. */
export function playSystemNotificationSound(): void {
  try {
    const AudioContextConstructor = window.AudioContext
    if (!AudioContextConstructor) return
    const context = new AudioContextConstructor()
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.16, context.currentTime + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.42)
    gain.connect(context.destination)
    const oscillator = context.createOscillator()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(880, context.currentTime)
    oscillator.frequency.setValueAtTime(660, context.currentTime + 0.16)
    oscillator.connect(gain)
    oscillator.start()
    oscillator.stop(context.currentTime + 0.44)
    oscillator.onended = () => { void context.close() }
  } catch {
    // Sound playback is optional and must not interrupt an AI response.
  }
}

export async function playActiveErrorNotificationSound(): Promise<void> {
  const id = localStorage.getItem(ACTIVE_ERROR_NOTIFICATION_SOUND_KEY)
  if (!id) return
  if (id === 'system') { playSystemNotificationSound(); return }
  try {
    const sound = (await loadNotificationSounds()).find((option) => option.id === id)
    if (sound) playNotificationSound(sound)
  } catch {
    // Sound playback is optional and must not interrupt an AI response.
  }
}

export async function playActiveNotificationSound(): Promise<void> {
  const id = localStorage.getItem(ACTIVE_NOTIFICATION_SOUND_KEY)
  if (!id) return
  try {
    const sound = (await loadNotificationSounds()).find((option) => option.id === id)
    if (sound) playNotificationSound(sound)
  } catch {
    // Sound playback is optional and must not interrupt an AI response.
  }
}
