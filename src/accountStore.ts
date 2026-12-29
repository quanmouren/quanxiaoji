export type AppAccount = {
  id: string
  name: string
  avatar: string
  loggedIn: boolean
  createdAt: number
}

const ACCOUNTS_KEY = 'miru-account-registry-v1'
const ACTIVE_ACCOUNT_KEY = 'miru-active-account-v1'
const PENDING_DELETES_KEY = 'miru-account-pending-deletes-v1'
const PREFIX = 'miru:account:'
const SHARED_KEYS = new Set([
  ACCOUNTS_KEY,
  ACTIVE_ACCOUNT_KEY,
  PENDING_DELETES_KEY,
  // WeChat Reading's offline worldbook library is intentionally shared.
  'wechat-reading-worldbooks',
  'wechat-reading-worldbook-categories',
  // App configuration is shared across login profiles.
  'mira-api-config',
  'mira-api-presets',
  'mira-app-font',
  'mira-active-notification-sound',
  'mira-active-error-notification-sound',
  'mira-home-wallpaper-url',
  'mira-home-wallpaper-effect',
  'mira-home-widget',
  'mira-home-show-labels',
  'mira-home-layout-locked',
  'mira-home-app-pages',
])
const EXPOSED_SHARED_KEYS = new Set([
  'wechat-reading-worldbooks', 'wechat-reading-worldbook-categories',
  'mira-api-config', 'mira-api-presets', 'mira-app-font',
  'mira-active-notification-sound', 'mira-active-error-notification-sound', 'mira-home-wallpaper-url',
  'mira-home-wallpaper-effect', 'mira-home-widget', 'mira-home-show-labels',
  'mira-home-layout-locked', 'mira-home-app-pages',
])
const SHARED_DATABASES = new Set(['mira-system-settings', 'mira-notifications'])
const APP_DATABASES = new Set(['mira-chat', 'miru-story-storage', 'mira-emojis', 'wechat-reading-worldbook-storage', 'mira-vector-memory'])
const nativeStorage = {
  getItem: Storage.prototype.getItem,
  setItem: Storage.prototype.setItem,
  removeItem: Storage.prototype.removeItem,
  clear: Storage.prototype.clear,
  key: Storage.prototype.key,
  length: Object.getOwnPropertyDescriptor(Storage.prototype, 'length')?.get,
}
const nativeIDB = {
  open: IDBFactory.prototype.open,
  deleteDatabase: IDBFactory.prototype.deleteDatabase,
  databases: IDBFactory.prototype.databases,
}
let installed = false

const SHARED_SETTING_KEYS = [
  'mira-api-config',
  'mira-api-presets',
  'mira-app-font',
  'mira-active-notification-sound',
  'mira-active-error-notification-sound',
  'mira-home-wallpaper-url',
  'mira-home-wallpaper-effect',
  'mira-home-widget',
  'mira-home-show-labels',
  'mira-home-layout-locked',
  'mira-home-app-pages',
]

function migrateSharedLocalSettings() {
  const activeId = activeIdRaw()
  const safeToRemove = new Set<string>()
  for (const key of SHARED_SETTING_KEYS) {
    // Use the active account's copy when present, so its current settings
    // become the shared settings; otherwise retain the existing global value.
    const activeValue = activeId === 'default' ? null : rawGet(`${PREFIX}${activeId}:${key}`)
    const sharedValue = rawGet(key)
    let selectedValue = activeValue ?? sharedValue
    if (selectedValue === null) {
      const anyAccountValue = readRegistry()
        .map((account) => account.id === 'default' ? rawGet(key) : rawGet(`${PREFIX}${account.id}:${key}`))
        .find((value) => value !== null)
      if (anyAccountValue !== undefined) selectedValue = anyAccountValue
    }
    try {
      if (selectedValue !== null) rawSet(key, selectedValue)
      if (selectedValue === null || rawGet(key) === selectedValue) safeToRemove.add(key)
    } catch {
      // Keep account copies intact if moving a value to shared storage fails.
    }
  }

  // Namespaced copies are obsolete once the shared value is established.
  const length = nativeStorage.length?.call(window.localStorage) ?? 0
  const staleKeys: string[] = []
  for (let i = 0; i < length; i++) {
    const physicalKey = nativeStorage.key.call(window.localStorage, i)
    if (physicalKey?.startsWith(PREFIX) && SHARED_SETTING_KEYS.some((key) => safeToRemove.has(key) && physicalKey.endsWith(`:${key}`))) {
      staleKeys.push(physicalKey)
    }
  }
  staleKeys.forEach((key) => nativeStorage.removeItem.call(window.localStorage, key))
}

type StoreSnapshot = { storeName: string; keys: IDBValidKey[]; values: unknown[] }

function readDatabaseSnapshots(name: string): Promise<StoreSnapshot[] | null> {
  return new Promise((resolve) => {
    const request = nativeIDB.open.call(window.indexedDB, name)
    request.onerror = () => resolve(null)
    request.onsuccess = () => {
      const db = request.result
      const storeNames = name.includes('mira-system-settings') ? ['settings'] : ['sounds']
      const snapshots: StoreSnapshot[] = []
      let pending = storeNames.filter((store) => db.objectStoreNames.contains(store)).length
      if (!pending) { db.close(); resolve([]); return }
      for (const storeName of storeNames) {
        if (!db.objectStoreNames.contains(storeName)) continue
        const tx = db.transaction(storeName, 'readonly')
        const store = tx.objectStore(storeName)
        const valuesRequest = store.getAll()
        const keysRequest = store.getAllKeys()
        let values: unknown[] | undefined
        let keys: IDBValidKey[] | undefined
        const finish = () => {
          if (values && keys) {
            snapshots.push({ storeName, keys, values })
            if (--pending === 0) { db.close(); resolve(snapshots) }
          }
        }
        valuesRequest.onsuccess = () => { values = valuesRequest.result; finish() }
        keysRequest.onsuccess = () => { keys = keysRequest.result; finish() }
        valuesRequest.onerror = keysRequest.onerror = () => { db.close(); resolve(null) }
      }
    }
  })
}

async function migrateSharedDatabase(name: string, accounts: AppAccount[], activeId: string) {
  if (!nativeIDB.databases) return
  const knownNames = new Set((await nativeIDB.databases.call(window.indexedDB)).map((db) => db.name).filter(Boolean))
  const sources = accounts
    .filter((account) => account.id !== 'default' && account.id !== activeId)
    .map((account) => `${dbPrefix(account.id)}${name}`)
    .filter((physicalName) => knownNames.has(physicalName))
  if (activeId !== 'default') {
    const activeName = `${dbPrefix(activeId)}${name}`
    if (knownNames.has(activeName)) sources.push(activeName)
  }
  if (!sources.length) return

  const snapshots: StoreSnapshot[] = []
  for (const source of sources) {
    const sourceSnapshots = await readDatabaseSnapshots(source)
    if (!sourceSnapshots) continue
    snapshots.push(...sourceSnapshots)
  }
  if (activeId === 'default' && knownNames.has(name)) {
    const defaultSnapshots = await readDatabaseSnapshots(name)
    if (defaultSnapshots) snapshots.push(...defaultSnapshots)
  }
  if (!snapshots.length) return

  const copied = await new Promise<boolean>((resolve) => {
    const request = nativeIDB.open.call(window.indexedDB, name)
    request.onupgradeneeded = () => {
      const db = request.result
      if (name === 'mira-system-settings' && !db.objectStoreNames.contains('settings')) db.createObjectStore('settings')
      if (name === 'mira-notifications' && !db.objectStoreNames.contains('sounds')) db.createObjectStore('sounds', { keyPath: 'id' })
    }
    request.onerror = () => resolve(false)
    request.onsuccess = () => {
      const db = request.result
      const storeNames = [...new Set(snapshots.map((snapshot) => snapshot.storeName))].filter((store) => db.objectStoreNames.contains(store))
      if (!storeNames.length) { db.close(); resolve(false); return }
      const tx = db.transaction(storeNames, 'readwrite')
      for (const snapshot of snapshots) {
        if (!db.objectStoreNames.contains(snapshot.storeName)) continue
        const store = tx.objectStore(snapshot.storeName)
        snapshot.values.forEach((value, index) => {
          if (store.keyPath === null) store.put(value, snapshot.keys[index])
          else store.put(value)
        })
      }
      tx.oncomplete = () => { db.close(); resolve(true) }
      tx.onerror = tx.onabort = () => { db.close(); resolve(false) }
    }
  })
  if (!copied) return

  // Remove per-account copies only after the data has been copied into the
  // shared database. A blocked delete is harmless; it can be retried later.
  for (const source of sources) {
    await new Promise<void>((resolve) => {
      const request = nativeIDB.deleteDatabase.call(window.indexedDB, source)
      request.onsuccess = request.onerror = request.onblocked = () => resolve()
    })
  }
}

function rawGet(key: string) { return nativeStorage.getItem.call(window.localStorage, key) }
function rawSet(key: string, value: string) { nativeStorage.setItem.call(window.localStorage, key, value) }
function createUniqueId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
function readRegistry(): AppAccount[] {
  try {
    const value = JSON.parse(rawGet(ACCOUNTS_KEY) || '[]')
    return Array.isArray(value) ? value.filter((account) => account && typeof account.id === 'string') : []
  } catch { return [] }
}
function writeRegistry(accounts: AppAccount[]) { rawSet(ACCOUNTS_KEY, JSON.stringify(accounts)) }
function activeIdRaw() { return rawGet(ACTIVE_ACCOUNT_KEY) || 'default' }
function dbPrefix(id: string) { return `${PREFIX}${id}:db:` }

export async function installAccountStorage() {
  if (installed || typeof window === 'undefined' || !window.localStorage || !window.indexedDB) return
  installed = true

  // Recover data written by an earlier attempted migration, and keep the
  // default account's legacy keys in place. This avoids duplicating large
  // localStorage values and preserves space on mobile WebViews.
  const defaultPrefix = `${PREFIX}default:`
  const beforeMigrationLength = nativeStorage.length?.call(window.localStorage) ?? 0
  const defaultValues: Array<[string, string]> = []
  for (let i = 0; i < beforeMigrationLength; i++) {
    const key = nativeStorage.key.call(window.localStorage, i)
    if (!key?.startsWith(defaultPrefix)) continue
    const value = nativeStorage.getItem.call(window.localStorage, key)
    if (value !== null) defaultValues.push([key.slice(defaultPrefix.length), value])
  }
  for (const [key, value] of defaultValues) {
    const physicalKey = `${defaultPrefix}${key}`
    nativeStorage.removeItem.call(window.localStorage, physicalKey)
    if (nativeStorage.getItem.call(window.localStorage, key) === null) rawSet(key, value)
  }

  // One-time, lossless migration: every pre-account app value becomes part of
  // the default account; shared Reading worldbooks remain at their old keys.
  if (!rawGet(ACCOUNTS_KEY)) {
    const nickname = rawGet('mira-profile-nickname') || 'User'
    const avatar = rawGet('mira-user-avatar') || ''
    writeRegistry([{ id: 'default', name: nickname, avatar, loggedIn: true, createdAt: Date.now() }])
    rawSet(ACTIVE_ACCOUNT_KEY, 'default')
  } else if (!readRegistry().length) {
    writeRegistry([{ id: 'default', name: 'User', avatar: '', loggedIn: true, createdAt: Date.now() }])
  }

  migrateSharedLocalSettings()
  const accounts = readRegistry()
  const activeId = activeIdRaw()
  for (const name of SHARED_DATABASES) {
    try { await migrateSharedDatabase(name, accounts, activeId) } catch { /* Preserve source databases and let the app open normally. */ }
  }

  const accountKey = (key: string) => SHARED_KEYS.has(key) || activeIdRaw() === 'default' ? key : `${PREFIX}${activeIdRaw()}:${key}`
  Storage.prototype.getItem = function (key: string) {
    return nativeStorage.getItem.call(this, accountKey(String(key)))
  }
  Storage.prototype.setItem = function (key: string, value: string) {
    nativeStorage.setItem.call(this, accountKey(String(key)), String(value))
  }
  Storage.prototype.removeItem = function (key: string) {
    nativeStorage.removeItem.call(this, accountKey(String(key)))
  }
  Storage.prototype.clear = function () {
    const activeId = activeIdRaw()
    const activePrefix = `${PREFIX}${activeId}:`
    const keys: string[] = []
    const length = nativeStorage.length?.call(this) ?? 0
    for (let i = 0; i < length; i++) {
      const key = nativeStorage.key.call(this, i)
      if (key?.startsWith(activePrefix) || (activeId === 'default' && key && !key.startsWith(PREFIX) && !SHARED_KEYS.has(key))) keys.push(key)
    }
    keys.forEach((key) => nativeStorage.removeItem.call(this, key))
  }
  Storage.prototype.key = function (index: number) {
    const logical: string[] = []
    const activeId = activeIdRaw()
    const activePrefix = `${PREFIX}${activeId}:`
    const length = nativeStorage.length?.call(this) ?? 0
    for (let i = 0; i < length; i++) {
      const key = nativeStorage.key.call(this, i)
      if (!key) continue
      if (key.startsWith(activePrefix)) logical.push(key.slice(activePrefix.length))
      else if (activeId === 'default' && !key.startsWith(PREFIX) && !SHARED_KEYS.has(key)) logical.push(key)
      else if (EXPOSED_SHARED_KEYS.has(key)) logical.push(key)
    }
    return logical[index] ?? null
  }
  Object.defineProperty(Storage.prototype, 'length', {
    configurable: true,
    get() {
      let count = 0
      const activeId = activeIdRaw()
      const activePrefix = `${PREFIX}${activeId}:`
      const length = nativeStorage.length?.call(this) ?? 0
      for (let i = 0; i < length; i++) {
        const key = nativeStorage.key.call(this, i)
        if (key?.startsWith(activePrefix) || (key && EXPOSED_SHARED_KEYS.has(key)) || (activeId === 'default' && key && !key.startsWith(PREFIX) && !SHARED_KEYS.has(key))) count++
      }
      return count
    },
  })

  IDBFactory.prototype.open = function (name: string, version?: number) {
    const physicalName = SHARED_DATABASES.has(name) || activeIdRaw() === 'default' ? name : `${dbPrefix(activeIdRaw())}${name}`
    return nativeIDB.open.call(this, physicalName, version)
  }
  IDBFactory.prototype.deleteDatabase = function (name: string) {
    const physicalName = SHARED_DATABASES.has(name) || activeIdRaw() === 'default' ? name : `${dbPrefix(activeIdRaw())}${name}`
    return nativeIDB.deleteDatabase.call(this, physicalName)
  }
  if (nativeIDB.databases) {
    IDBFactory.prototype.databases = async function () {
      const all = await nativeIDB.databases!.call(this)
      const id = activeIdRaw()
      if (id === 'default') return all.filter((db) => !db.name?.startsWith(`${PREFIX}`))
      const prefix = dbPrefix(id)
      return all.filter((db) => SHARED_DATABASES.has(db.name || '') || db.name?.startsWith(prefix))
        .map((db) => db.name?.startsWith(prefix) ? ({ ...db, name: db.name.slice(prefix.length) }) : db)
    }
  }
  await cleanupPendingAccountDatabases()
}

async function deletePhysicalAccountDatabases(id: string) {
  const prefix = dbPrefix(id)
  const names = nativeIDB.databases
    ? (await nativeIDB.databases.call(window.indexedDB)).map((db) => db.name).filter((name): name is string => Boolean(name && (id === 'default' ? APP_DATABASES.has(name) : name.startsWith(prefix))))
    : [...APP_DATABASES].map((name) => id === 'default' ? name : `${prefix}${name}`)
  for (const name of names) {
    await new Promise<void>((resolve) => {
      const request = nativeIDB.deleteDatabase.call(window.indexedDB, name)
      request.onsuccess = request.onerror = request.onblocked = () => resolve()
    })
  }
}

async function cleanupPendingAccountDatabases() {
  let pending: string[] = []
  try { pending = JSON.parse(rawGet(PENDING_DELETES_KEY) || '[]') } catch { /* ignore malformed cleanup marker */ }
  for (const id of pending) await deletePhysicalAccountDatabases(id)
  if (pending.length) rawSet(PENDING_DELETES_KEY, '[]')
}

export function listAccounts(): AppAccount[] { return readRegistry() }
export function getActiveAccount(): AppAccount {
  const id = activeIdRaw()
  return readRegistry().find((account) => account.id === id) ?? readRegistry()[0] ?? { id: 'default', name: 'User', avatar: '', loggedIn: true, createdAt: Date.now() }
}
export function getAccountPersona(id: string): string {
  const key = id === 'default' ? 'mira-account-persona' : `${PREFIX}${id}:mira-account-persona`
  return rawGet(key) ?? ''
}
export function setAccountPersona(id: string, persona: string) {
  const key = id === 'default' ? 'mira-account-persona' : `${PREFIX}${id}:mira-account-persona`
  rawSet(key, persona)
}
export function createAccount(name: string, avatar: string, persona = ''): AppAccount {
  const account: AppAccount = { id: createUniqueId(), name: name.trim(), avatar, loggedIn: true, createdAt: Date.now() }
  rawSet(`${PREFIX}${account.id}:mira-profile-nickname`, account.name)
  rawSet(`${PREFIX}${account.id}:mira-profile-wechat-id`, `wxid_${createUniqueId().replace(/-/g, '').slice(0, 12)}`)
  rawSet(`${PREFIX}${account.id}:mira-user-avatar`, avatar)
  setAccountPersona(account.id, persona)
  writeRegistry([...readRegistry(), account])
  return account
}
export function updateAccount(id: string, patch: Partial<Pick<AppAccount, 'name' | 'avatar' | 'loggedIn'>>) {
  const accounts = readRegistry().map((account) => account.id === id ? { ...account, ...patch, name: patch.name?.trim() || account.name } : account)
  writeRegistry(accounts)
  if (id === activeIdRaw()) {
    if (patch.name !== undefined) localStorage.setItem('mira-profile-nickname', patch.name.trim())
    if (patch.avatar !== undefined) localStorage.setItem('mira-user-avatar', patch.avatar)
    window.dispatchEvent(new Event('mira-profile-changed'))
    if (patch.avatar !== undefined) window.dispatchEvent(new Event('mira-user-avatar-changed'))
  }
}
export function switchAccount(id: string) {
  if (!readRegistry().some((account) => account.id === id)) throw new Error('找不到此账号')
  rawSet(ACTIVE_ACCOUNT_KEY, id)
}
export async function deleteAccount(id: string): Promise<string | null> {
  const accounts = readRegistry()
  if (!accounts.some((account) => account.id === id)) return activeIdRaw()
  if (accounts.length < 2) throw new Error('至少保留一个账号')
  const deletingActive = activeIdRaw() === id
  const replacement = accounts.find((account) => account.id !== id)!
  const localPrefix = `${PREFIX}${id}:`
  const keys: string[] = []
  const length = nativeStorage.length?.call(window.localStorage) ?? 0
  for (let i = 0; i < length; i++) {
    const key = nativeStorage.key.call(window.localStorage, i)
    if (key?.startsWith(localPrefix) || (id === 'default' && key && !key.startsWith(PREFIX) && !SHARED_KEYS.has(key))) keys.push(key)
  }
  keys.forEach((key) => nativeStorage.removeItem.call(window.localStorage, key))
  writeRegistry(accounts.filter((account) => account.id !== id))
  const active = activeIdRaw() === id ? replacement.id : activeIdRaw()
  rawSet(ACTIVE_ACCOUNT_KEY, active)
  if (deletingActive) {
    const pending = new Set<string>()
    try { (JSON.parse(rawGet(PENDING_DELETES_KEY) || '[]') as string[]).forEach((pendingId) => pending.add(pendingId)) } catch { /* ignore */ }
    pending.add(id)
    rawSet(PENDING_DELETES_KEY, JSON.stringify([...pending]))
  } else {
    await deletePhysicalAccountDatabases(id)
  }
  return active
}
