export type EmojiSticker = { id: string; src: string; name?: string }
export type EmojiGroup = { id: string; name: string; stickers: EmojiSticker[] }

const databaseName = 'mira-emojis'
const defaultGroups: EmojiGroup[] = [{ id: 'favorites', name: '收藏', stickers: [] }]

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('library', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function loadEmojiGroups(): Promise<EmojiGroup[]> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const request = database.transaction('library', 'readonly').objectStore('library').get('groups')
    request.onsuccess = () => {
      const groups = request.result?.groups as EmojiGroup[] | undefined
      database.close()
      resolve(groups?.length ? groups : defaultGroups)
    }
    request.onerror = () => { database.close(); reject(request.error) }
  })
}

export async function saveEmojiGroups(groups: EmojiGroup[]) {
  const database = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('library', 'readwrite')
    transaction.objectStore('library').put({ id: 'groups', groups })
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error) }
  })
}
