import { exportStoryDataFiles, flushStoryDataWrites, getStoryDataLocation, restoreStoryDataFiles } from './storyStore'

type BackupRecord = { key?: IDBValidKey; value: unknown }
type BackupStore = {
  name: string
  keyPath: string | string[] | null
  autoIncrement: boolean
  indexes: Array<{ name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }>
  records: BackupRecord[]
}
type BackupDatabase = { name: string; version: number; stores: BackupStore[] }
export type DeviceBackup = {
  format: 'miru-device-backup'
  version: 1
  exportedAt: string
  localStorage: Record<string, string>
  databases: BackupDatabase[]
  storyDataStorage?: { locationName: string; files: Record<string, string> }
}

const KNOWN_DATABASES = ['mira-chat', 'mira-emojis', 'mira-system-settings', 'mira-notifications', 'miru-story-storage']
const BLOB_MARKER = '__miru_backup_blob__'

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('无法读取备份文件数据'))
    reader.onerror = () => reject(reader.error ?? new Error('无法读取备份文件数据'))
    reader.readAsDataURL(blob)
  })
}

async function encodeValue(value: unknown): Promise<unknown> {
  if (value instanceof Blob) {
    return {
      [BLOB_MARKER]: true,
      type: value.type,
      fileName: value instanceof File ? value.name : undefined,
      lastModified: value instanceof File ? value.lastModified : undefined,
      data: await blobToDataUrl(value),
    }
  }
  if (Array.isArray(value)) return Promise.all(value.map(encodeValue))
  if (value && typeof value === 'object') {
    const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await encodeValue(item)] as const))
    return Object.fromEntries(entries)
  }
  return value
}

function dataUrlToBlob(dataUrl: string, type: string): Blob {
  const base64 = dataUrl.split(',')[1] ?? ''
  const binary = atob(base64)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new Blob([bytes], { type })
}

async function decodeValue(value: unknown): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map(decodeValue))
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (record[BLOB_MARKER] === true && typeof record.data === 'string') {
      const blob = dataUrlToBlob(record.data, typeof record.type === 'string' ? record.type : '')
      return typeof record.fileName === 'string'
        ? new File([blob], record.fileName, { type: blob.type, lastModified: typeof record.lastModified === 'number' ? record.lastModified : Date.now() })
        : blob
    }
    const entries = await Promise.all(Object.entries(record).map(async ([key, item]) => [key, await decodeValue(item)] as const))
    return Object.fromEntries(entries)
  }
  return value
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error(`无法读取数据库：${name}`))
  })
}

function readStore(database: IDBDatabase, name: string): Promise<BackupRecord[]> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(name, 'readonly')
    const store = transaction.objectStore(name)
    const keysRequest = store.getAllKeys()
    const valuesRequest = store.getAll()
    transaction.oncomplete = () => resolve(valuesRequest.result.map((value, index) => ({ key: keysRequest.result[index], value })))
    transaction.onerror = () => reject(transaction.error ?? new Error(`无法读取数据表：${name}`))
    transaction.onabort = () => reject(transaction.error ?? new Error(`读取数据表失败：${name}`))
  })
}

export async function createDeviceBackup(): Promise<DeviceBackup> {
  await flushStoryDataWrites()
  const localStorageData = Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => {
    const key = localStorage.key(index)!
    return [key, localStorage.getItem(key) ?? '']
  }))
  const factory = indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> }
  const databaseNames = factory.databases
    ? (await factory.databases()).map(({ name }) => name).filter((name): name is string => Boolean(name))
    : KNOWN_DATABASES
  const databases: BackupDatabase[] = []
  for (const name of databaseNames) {
    const database = await openDatabase(name)
    try {
      const stores: BackupStore[] = []
      for (const storeName of Array.from(database.objectStoreNames)) {
        const store = database.transaction(storeName, 'readonly').objectStore(storeName)
        const indexes = Array.from(store.indexNames, (indexName) => {
          const index = store.index(indexName)
          return { name: index.name, keyPath: index.keyPath as string | string[], unique: index.unique, multiEntry: index.multiEntry }
        })
        const records = await readStore(database, storeName)
        stores.push({
          name: storeName,
          keyPath: store.keyPath as string | string[] | null,
          autoIncrement: store.autoIncrement,
          indexes,
          records: await Promise.all(records.map(async ({ key, value }) => ({ key, value: await encodeValue(value) }))),
        })
      }
      databases.push({ name, version: database.version, stores })
    } finally {
      database.close()
    }
  }
  const storyDataStorage = await exportStoryDataFiles()
  return {
    format: 'miru-device-backup', version: 1, exportedAt: new Date().toISOString(),
    localStorage: localStorageData, databases,
    ...(storyDataStorage ? { storyDataStorage } : {}),
  }
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error(`无法清理数据库：${name}`))
    request.onblocked = () => reject(new Error(`数据库仍在使用中，请先关闭其他应用页面后重试：${name}`))
  })
}

function createAndRestoreDatabase(backup: BackupDatabase): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(backup.name, backup.version)
    request.onupgradeneeded = () => {
      const database = request.result
      for (const storeData of backup.stores) {
        if (database.objectStoreNames.contains(storeData.name)) continue
        const store = database.createObjectStore(storeData.name, {
          keyPath: storeData.keyPath ?? undefined,
          autoIncrement: storeData.autoIncrement,
        })
        for (const index of storeData.indexes) store.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry })
      }
    }
    request.onerror = () => reject(request.error ?? new Error(`无法恢复数据库：${backup.name}`))
    request.onsuccess = async () => {
      const database = request.result
      try {
        const decodedStores = await Promise.all(backup.stores.map(async (store) => ({
          name: store.name,
          records: await Promise.all(store.records.map(async (record) => ({ key: record.key, value: await decodeValue(record.value) }))),
        })))
        if (decodedStores.length) {
          const transaction = database.transaction(decodedStores.map(({ name }) => name), 'readwrite')
          for (const { name, records } of decodedStores) {
            const store = transaction.objectStore(name)
            for (const record of records) {
              if (store.keyPath === null && record.key !== undefined) store.put(record.value, record.key)
              else store.put(record.value)
            }
          }
          transaction.oncomplete = () => { database.close(); resolve() }
          transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error(`数据写入失败：${backup.name}`)) }
          transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error(`数据恢复失败：${backup.name}`)) }
        } else {
          database.close()
          resolve()
        }
      } catch (error) {
        database.close()
        reject(error)
      }
    }
  })
}

export function isDeviceBackup(value: unknown): value is DeviceBackup {
  if (!value || typeof value !== 'object') return false
  const backup = value as Partial<DeviceBackup>
  const storyStorage = (value as { storyDataStorage?: unknown }).storyDataStorage
  const validStoryStorage = storyStorage === undefined || Boolean(
    storyStorage && typeof storyStorage === 'object'
    && (storyStorage as { files?: unknown }).files
    && typeof (storyStorage as { files: unknown }).files === 'object'
    && !Array.isArray((storyStorage as { files: unknown }).files)
    && Object.values((storyStorage as { files: Record<string, unknown> }).files).every((content) => typeof content === 'string')
  )
  return backup.format === 'miru-device-backup'
    && backup.version === 1
    && Boolean(backup.localStorage && typeof backup.localStorage === 'object')
    && Array.isArray(backup.databases)
    && validStoryStorage
}

function findJsonObjectEnd(text: string): number | null {
  if (text[0] !== '{') return null
  const closers: string[] = []
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') inString = true
    else if (character === '{') closers.push('}')
    else if (character === '[') closers.push(']')
    else if (character === '}' || character === ']') {
      if (closers.pop() !== character) return null
      if (!closers.length) return index + 1
    }
  }
  return null
}

export function parseDeviceBackupContents(contents: string): { backup: DeviceBackup; trailingDataIgnored: boolean } {
  const text = contents.replace(/^\uFEFF/, '').trimStart()
  try {
    const parsed: unknown = JSON.parse(text)
    if (!isDeviceBackup(parsed)) throw new Error('这不是有效的 MIRU 备份文件')
    return { backup: parsed, trailingDataIgnored: false }
  } catch (error) {
    if (error instanceof Error && error.message === '这不是有效的 MIRU 备份文件') throw error
    const end = findJsonObjectEnd(text)
    if (end !== null && text.slice(end).trim()) {
      try {
        const parsed: unknown = JSON.parse(text.slice(0, end))
        if (isDeviceBackup(parsed)) return { backup: parsed, trailingDataIgnored: true }
      } catch { /* Fall through and report the original parse error. */ }
    }
    throw error
  }
}

export async function restoreDeviceBackup(backup: DeviceBackup): Promise<void> {
  if (backup.storyDataStorage) {
    if (!await getStoryDataLocation()) throw new Error('请先选择剧情数据保存文件夹，再恢复包含剧情数据的备份')
    // Restore external story files before replacing browser data, so a storage
    // permission or disk error cannot leave the rest of the backup half-applied.
    await restoreStoryDataFiles(backup.storyDataStorage)
  }
  const factory = indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> }
  const existing = factory.databases
    ? (await factory.databases()).map(({ name }) => name).filter((name): name is string => Boolean(name))
    : KNOWN_DATABASES
  await Promise.all([...new Set([...existing, ...backup.databases.map(({ name }) => name)])].map(deleteDatabase))
  localStorage.clear()
  for (const [key, value] of Object.entries(backup.localStorage)) localStorage.setItem(key, value)
  for (const database of backup.databases) await createAndRestoreDatabase(database)
}

export async function resetDeviceData(): Promise<void> {
  const factory = indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> }
  const names = factory.databases
    ? (await factory.databases()).map(({ name }) => name).filter((name): name is string => Boolean(name))
    : KNOWN_DATABASES
  await Promise.all(names.map(deleteDatabase))
  localStorage.clear()
  sessionStorage.clear()
}
