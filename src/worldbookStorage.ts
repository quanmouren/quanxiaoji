const DATABASE_NAME = 'wechat-reading-worldbook-storage'
const STORE_NAME = 'library'
const RECORD_KEY = 'books'
const LEGACY_KEY = 'wechat-reading-worldbooks'

export type StoredWorldbook = { id: string; [key: string]: unknown }

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开本地世界书存储'))
  })
}

export async function loadWorldbooks<T extends StoredWorldbook = StoredWorldbook>(): Promise<T[]> {
  const database = await openDatabase()
  try {
    const stored = await new Promise<T[] | undefined>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(RECORD_KEY)
      request.onsuccess = () => resolve(request.result as T[] | undefined)
      request.onerror = () => reject(request.error ?? new Error('读取世界书失败'))
    })
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (!legacy) return stored ?? []
    const parsed = JSON.parse(legacy) as T[]
    if (!Array.isArray(parsed)) throw new Error('旧世界书数据格式异常')
    const merged = [...(stored ?? [])]
    const knownIds = new Set(merged.map((book) => book.id))
    for (const book of parsed) if (!knownIds.has(book.id)) merged.push(book)
    await saveWorldbooks(merged)
    return merged
  } finally { database.close() }
}

export async function saveWorldbooks<T extends StoredWorldbook>(books: T[]): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).put(books, RECORD_KEY)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('世界书写入失败'))
      transaction.onabort = () => reject(transaction.error ?? new Error('世界书写入已取消'))
    })
  } finally { database.close() }
}
