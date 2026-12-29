const DATABASE_NAME = 'mira-system-settings'
const STORE_NAME = 'settings'
const WALLPAPER_KEY = 'home-wallpaper'
const WALLPAPER_HISTORY_KEY = 'home-wallpaper-history'

export type WallpaperHistoryEntry = {
  id: string
  kind: 'url' | 'local' | 'default'
  url?: string
  image?: Blob
  updatedAt: number
}

export const HOME_WALLPAPER_URL_KEY = 'mira-home-wallpaper-url'
export const HOME_WALLPAPER_CHANGED_EVENT = 'mira-home-wallpaper-changed'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开壁纸存储'))
  })
}

export async function loadHomeWallpaper(): Promise<Blob | null> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).get(WALLPAPER_KEY)
    request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null)
    request.onerror = () => reject(request.error ?? new Error('无法读取壁纸'))
    transaction.oncomplete = () => database.close()
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('无法读取壁纸')) }
  })
}

export async function saveHomeWallpaper(image: Blob): Promise<void> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(image, WALLPAPER_KEY)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('壁纸保存失败')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('壁纸保存失败')) }
  })
}

export async function clearHomeWallpaper(): Promise<void> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(WALLPAPER_KEY)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('壁纸清除失败')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('壁纸清除失败')) }
  })
}

async function getLocalWallpaperId(image: Blob): Promise<string> {
  const bytes = new Uint8Array(await image.arrayBuffer())
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    return `local:${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }
  let hash = 2166136261
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619)
  return `local:${(hash >>> 0).toString(16)}-${image.size}`
}

export async function loadWallpaperHistory(): Promise<WallpaperHistoryEntry[]> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).get(WALLPAPER_HISTORY_KEY)
    let entries: WallpaperHistoryEntry[] = []
    request.onsuccess = () => {
      if (Array.isArray(request.result)) entries = request.result as WallpaperHistoryEntry[]
    }
    request.onerror = () => reject(request.error ?? new Error('无法读取壁纸历史'))
    transaction.oncomplete = () => { database.close(); resolve(entries) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('无法读取壁纸历史')) }
  })
}

export async function recordWallpaperHistory(entry: Omit<WallpaperHistoryEntry, 'id' | 'updatedAt'>): Promise<WallpaperHistoryEntry[]> {
  const id = entry.kind === 'url'
    ? `url:${new URL(entry.url ?? '').toString()}`
    : entry.kind === 'local' && entry.image
      ? await getLocalWallpaperId(entry.image)
      : 'default'
  const nextEntry: WallpaperHistoryEntry = { ...entry, id, updatedAt: Date.now() }
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(WALLPAPER_HISTORY_KEY)
    let entries: WallpaperHistoryEntry[] = []
    request.onsuccess = () => {
      const previous = Array.isArray(request.result) ? request.result as WallpaperHistoryEntry[] : []
      entries = [nextEntry, ...previous.filter((item) => item.id !== id)].slice(0, 20)
      store.put(entries, WALLPAPER_HISTORY_KEY)
    }
    request.onerror = () => reject(request.error ?? new Error('无法保存壁纸历史'))
    transaction.oncomplete = () => { database.close(); resolve(entries) }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('无法保存壁纸历史')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('无法保存壁纸历史')) }
  })
}

export async function deleteWallpaperHistoryEntry(id: string): Promise<WallpaperHistoryEntry[]> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(WALLPAPER_HISTORY_KEY)
    let entries: WallpaperHistoryEntry[] = []
    request.onsuccess = () => {
      const previous = Array.isArray(request.result) ? request.result as WallpaperHistoryEntry[] : []
      entries = previous.filter((item) => item.id !== id)
      store.put(entries, WALLPAPER_HISTORY_KEY)
    }
    request.onerror = () => reject(request.error ?? new Error('无法删除壁纸历史'))
    transaction.oncomplete = () => { database.close(); resolve(entries) }
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('无法删除壁纸历史')) }
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('无法删除壁纸历史')) }
  })
}
