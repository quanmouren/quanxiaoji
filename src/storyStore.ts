import { Capacitor, registerPlugin } from '@capacitor/core'

export type StoryMessage = { id: string; role: 'user' | 'assistant'; content: string; sentAt: string; alternatives?: string[] }
export type StoryWorldbookEntry = { id: string; comment: string; keys: string[]; secondaryKeys: string[]; content: string; enabled: boolean; constant: boolean; selective: boolean; position?: number; depth?: number; insertionOrder?: number; probability?: number; injectionRole?: 'system' | 'user' | 'assistant' }
export type StoryWorldbook = { id: string; name: string; content: string; entries?: StoryWorldbookEntry[] }
export type StoryPresetPrompt = { id: string; name: string; role: 'system' | 'user' | 'assistant'; content: string; enabled: boolean; marker?: boolean; groupId?: string; favorite?: boolean }
export type StoryPresetGroup = { id: string; name: string; enabled: boolean; promptIds: string[] }
export type StoryPresetRegexRule = { id: string; scriptName: string; findRegex: string; replaceString: string; enabled: boolean; placement: number[]; promptOnly: boolean; markdownOnly: boolean; minDepth?: number | null; maxDepth?: number | null; runOnEdit: boolean; substituteRegex: number; trimStrings: string[]; extra?: Record<string, unknown> }
export type StoryPreset = { id: string; name: string; instructions: string; prompts?: StoryPresetPrompt[]; groups?: StoryPresetGroup[]; regexRules?: StoryPresetRegexRule[]; temperature?: number; generationSettings?: Record<string, unknown>; promptOrderVersion?: number; raw?: unknown }
export type StorySave = { id: string; name: string; createdAt: string; messages: StoryMessage[] }
export type StoryCharacterData = { messages: StoryMessage[]; worldbooks: StoryWorldbook[]; presets: StoryPreset[]; activePresetId?: string; saves?: StorySave[] }

const STORY_DATA_KEY = 'miru-story-data-v1'
const STORY_PRESETS_KEY = 'miru-story-presets-v1'
const STORY_DB_NAME = 'miru-story-storage'
const STORY_DB_VERSION = 1
const STORY_PRESETS_OBJECT_STORE = 'shared-presets'
const STORY_PRESETS_RECORD_ID = 'all'
let sharedPresetWriteQueue: Promise<void> = Promise.resolve()
let storyCharacterWriteQueue: Promise<void> = Promise.resolve()
const storyCharacterCache = new Map<string, StoryCharacterData>()
export type StoryDataLocation = { uri: string; name: string }
type NativeStoryStoragePlugin = {
  chooseDirectory(): Promise<{ uri?: string | null; name?: string | null }>
  getDirectory(): Promise<{ uri?: string | null; name?: string | null }>
  setDirectory(options: { uri: string; name: string }): Promise<void>
  listStoryFiles(options: { uri: string }): Promise<{ names: string[] }>
  readStoryFile(options: { uri: string; name: string }): Promise<{ content?: string | null }>
  writeStoryFile(options: { uri: string; name: string; content: string }): Promise<void>
  deleteStoryFile(options: { uri: string; name: string }): Promise<void>
}
const NativeStoryStorage = registerPlugin<NativeStoryStoragePlugin>('NativeStoryStorage')

function storyFileName(characterId: string) {
  return `story-${encodeURIComponent(characterId)}.json`
}

function characterIdFromFileName(name: string) {
  const match = /^story-(.+)\.json$/.exec(name)
  if (!match) return null
  try { return decodeURIComponent(match[1]) } catch { return null }
}

function parsedCharacterData(value: unknown): StoryCharacterData {
  if (!value || typeof value !== 'object') return { messages: [], worldbooks: [], presets: [] }
  const data = value as Partial<StoryCharacterData>
  return {
    messages: Array.isArray(data.messages) ? data.messages : [],
    worldbooks: Array.isArray(data.worldbooks) ? data.worldbooks : [],
    presets: [],
    ...(typeof data.activePresetId === 'string' ? { activePresetId: data.activePresetId } : {}),
    ...(Array.isArray(data.saves) ? { saves: data.saves.filter((save): save is StorySave => Boolean(
      save && typeof save === 'object'
      && typeof (save as StorySave).id === 'string'
      && typeof (save as StorySave).name === 'string'
      && typeof (save as StorySave).createdAt === 'string'
      && Array.isArray((save as StorySave).messages)
    )) } : {}),
  }
}

function withSharedPresets(data: StoryCharacterData): StoryCharacterData {
  return { ...data, presets: loadSharedStoryPresets() }
}

function readAll(): Record<string, StoryCharacterData> {
  try {
    const value = JSON.parse(localStorage.getItem(STORY_DATA_KEY) ?? '{}') as Record<string, StoryCharacterData>
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

export function loadSharedStoryPresets(): StoryPreset[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORY_PRESETS_KEY) ?? 'null') as unknown
    if (Array.isArray(saved)) return saved.filter((item): item is StoryPreset => Boolean(
      item && typeof item === 'object'
      && typeof item.id === 'string'
      && typeof item.name === 'string'
      && typeof item.instructions === 'string'
    )).map((item) => ({
      ...item,
      prompts: Array.isArray(item.prompts) ? item.prompts.filter((prompt) => Boolean(
        prompt && typeof prompt.id === 'string' && typeof prompt.name === 'string'
        && typeof prompt.content === 'string'
      )) : [],
      groups: Array.isArray(item.groups) ? item.groups.filter((group) => Boolean(
        group && typeof group.id === 'string' && typeof group.name === 'string'
      )).map((group) => ({
        ...group,
        enabled: group.enabled !== false,
        promptIds: Array.isArray(group.promptIds) ? group.promptIds.filter((id): id is string => typeof id === 'string') : [],
      })) : [],
    }))
  } catch { /* Migrate presets stored in per-character data below. */ }
  const unique = new Map<string, StoryPreset>()
  for (const data of Object.values(readAll())) {
    if (!Array.isArray(data?.presets)) continue
    for (const preset of data.presets) if (preset?.id && !unique.has(preset.id)) unique.set(preset.id, preset)
  }
  const presets = [...unique.values()]
  try { localStorage.setItem(STORY_PRESETS_KEY, JSON.stringify(presets)) } catch { /* Keep migrated presets available in memory. */ }
  return presets
}

function compactStoryPresets(presets: StoryPreset[]) {
  // Parsed prompts/groups are the durable representation. Keeping both the
  // entire source JSON and its parsed prompt bodies nearly doubles storage.
  return presets.map((preset) => {
    const saved = { ...preset }
    delete saved.raw
    return { ...saved, instructions: preset.prompts?.length ? '' : preset.instructions }
  })
}

function openStoryDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('当前设备不支持本地数据库')); return }
    let request: IDBOpenDBRequest
    try { request = indexedDB.open(STORY_DB_NAME, STORY_DB_VERSION) }
    catch (cause) { reject(cause); return }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORY_PRESETS_OBJECT_STORE)) request.result.createObjectStore(STORY_PRESETS_OBJECT_STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('打开剧情数据存储失败'))
    request.onblocked = () => reject(new Error('剧情数据存储正被其他页面占用，请关闭其他应用窗口后重试'))
  })
}

async function readPresetsFromDatabase(): Promise<StoryPreset[] | null> {
  const database = await openStoryDatabase()
  try {
    const record = await new Promise<{ id: string; presets: StoryPreset[] } | undefined>((resolve, reject) => {
      const request = database.transaction(STORY_PRESETS_OBJECT_STORE, 'readonly').objectStore(STORY_PRESETS_OBJECT_STORE).get(STORY_PRESETS_RECORD_ID)
      request.onsuccess = () => resolve(request.result as { id: string; presets: StoryPreset[] } | undefined)
      request.onerror = () => reject(request.error ?? new Error('读取剧情预设失败'))
    })
    return Array.isArray(record?.presets) ? record.presets : null
  } finally { database.close() }
}

async function writePresetsToDatabase(presets: StoryPreset[]) {
  const database = await openStoryDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORY_PRESETS_OBJECT_STORE, 'readwrite')
      transaction.objectStore(STORY_PRESETS_OBJECT_STORE).put({ id: STORY_PRESETS_RECORD_ID, presets: compactStoryPresets(presets) })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('保存剧情预设失败'))
      transaction.onabort = () => reject(transaction.error ?? new Error('保存剧情预设失败'))
    })
  } finally { database.close() }
}

export async function loadSharedStoryPresetsPersistent(): Promise<StoryPreset[]> {
  // Do not read a snapshot while a save triggered by the previous screen is
  // still queued. This is especially important when reopening the story page
  // immediately after editing preset regex rules.
  await sharedPresetWriteQueue
  const stored = await readPresetsFromDatabase()
  if (stored) return stored
  const legacy = loadSharedStoryPresets()
  if (legacy.length) {
    await writePresetsToDatabase(legacy)
    try { localStorage.removeItem(STORY_PRESETS_KEY) } catch { /* The database copy is already durable. */ }
  }
  return legacy
}

export async function saveSharedStoryPresets(presets: StoryPreset[]) {
  // Capture an immutable snapshot now, then serialize writes so an older,
  // slower IndexedDB transaction can never overwrite a newer preset version.
  const snapshot = JSON.parse(JSON.stringify(compactStoryPresets(presets))) as StoryPreset[]
  const write = async () => {
    try {
      await writePresetsToDatabase(snapshot)
      // Free the old localStorage quota after the database copy is committed.
      try { localStorage.removeItem(STORY_PRESETS_KEY) } catch { /* The database remains the source of truth. */ }
    } catch (cause) {
      // Older or restricted WebViews can still use the legacy store as a fallback.
      localStorage.setItem(STORY_PRESETS_KEY, JSON.stringify(snapshot))
      if (cause instanceof Error && cause.message) console.warn('剧情预设已回退到浏览器存储：', cause.message)
    }
  }
  const pending = sharedPresetWriteQueue.then(write)
  sharedPresetWriteQueue = pending.catch(() => {})
  return pending
}

export function loadStoryCharacterData(characterId: string): StoryCharacterData {
  const cached = storyCharacterCache.get(characterId)
  if (cached) return withSharedPresets(cached)
  const value = readAll()[characterId]
  const data = parsedCharacterData(value)
  storyCharacterCache.set(characterId, data)
  return withSharedPresets(data)
}

export async function loadStoryCharacterDataPersistent(characterId: string): Promise<StoryCharacterData> {
  await storyCharacterWriteQueue
  if (Capacitor.isNativePlatform()) {
    const location = await NativeStoryStorage.getDirectory()
    if (location.uri) {
      const saved = await NativeStoryStorage.readStoryFile({ uri: location.uri, name: storyFileName(characterId) })
      const data = saved.content ? parsedCharacterData(JSON.parse(saved.content)) : { messages: [], worldbooks: [], presets: [] }
      storyCharacterCache.set(characterId, data)
      return withSharedPresets(data)
    }
  }
  return loadStoryCharacterData(characterId)
}

export async function saveStoryCharacterData(characterId: string, data: StoryCharacterData) {
  const snapshot = parsedCharacterData(JSON.parse(JSON.stringify({ ...data, presets: [] })))
  storyCharacterCache.set(characterId, snapshot)
  const write = async () => {
    if (Capacitor.isNativePlatform()) {
      const location = await NativeStoryStorage.getDirectory()
      if (location.uri) {
        await NativeStoryStorage.writeStoryFile({ uri: location.uri, name: storyFileName(characterId), content: JSON.stringify(snapshot) })
        return
      }
    }
    const all = readAll()
    all[characterId] = snapshot
    localStorage.setItem(STORY_DATA_KEY, JSON.stringify(all))
  }
  const pending = storyCharacterWriteQueue.then(write)
  storyCharacterWriteQueue = pending.catch(() => {})
  return pending
}

export async function getStoryDataLocation(): Promise<StoryDataLocation | null> {
  if (!Capacitor.isNativePlatform()) return null
  const location = await NativeStoryStorage.getDirectory()
  return location.uri ? { uri: location.uri, name: location.name?.trim() || '已选择的文件夹' } : null
}

export async function flushStoryDataWrites(): Promise<void> {
  await Promise.all([storyCharacterWriteQueue, sharedPresetWriteQueue])
}

export async function exportStoryDataFiles(): Promise<{ locationName: string; files: Record<string, string> } | undefined> {
  await storyCharacterWriteQueue
  if (!Capacitor.isNativePlatform()) return undefined
  const location = await getStoryDataLocation()
  if (!location) return undefined
  const { names } = await NativeStoryStorage.listStoryFiles({ uri: location.uri })
  const files = await Promise.all(names.map(async (name) => {
    const { content } = await NativeStoryStorage.readStoryFile({ uri: location.uri, name })
    if (content == null) throw new Error(`备份时无法读取剧情文件：${name}`)
    return [name, content] as const
  }))
  return { locationName: location.name, files: Object.fromEntries(files) }
}

export async function restoreStoryDataFiles(storyData: { files: Record<string, string> }): Promise<void> {
  if (!Capacitor.isNativePlatform()) throw new Error('此备份包含本地剧情文件，请在 Android 应用中恢复')
  const location = await getStoryDataLocation()
  if (!location) throw new Error('请先选择剧情数据保存文件夹，再恢复包含剧情数据的备份')
  const validFiles = Object.entries(storyData.files).filter(([name, content]) => characterIdFromFileName(name) !== null && typeof content === 'string')
  const targetNames = new Set(validFiles.map(([name]) => name))
  const existing = await NativeStoryStorage.listStoryFiles({ uri: location.uri })
  for (const name of existing.names) if (!targetNames.has(name)) await NativeStoryStorage.deleteStoryFile({ uri: location.uri, name })
  for (const [name, content] of validFiles) await NativeStoryStorage.writeStoryFile({ uri: location.uri, name, content })
  storyCharacterCache.clear()
}

export async function chooseStoryDataLocation(): Promise<StoryDataLocation | null> {
  if (!Capacitor.isNativePlatform()) throw new Error('请选择已安装的 Android 应用，在“我的设备”中设置剧情数据保存位置')
  await storyCharacterWriteQueue
  const previousLocation = await getStoryDataLocation()
  const selected = await NativeStoryStorage.chooseDirectory()
  if (!selected.uri) return null
  const nextLocation = { uri: selected.uri, name: selected.name?.trim() || '已选择的文件夹' }
  if (previousLocation?.uri === nextLocation.uri) return previousLocation

  const legacyData = previousLocation ? {} : readAll()
  const ids = new Set<string>([...Object.keys(legacyData), ...storyCharacterCache.keys()])
  if (previousLocation) {
    const { names } = await NativeStoryStorage.listStoryFiles({ uri: previousLocation.uri })
    for (const name of names) {
      const id = characterIdFromFileName(name)
      if (id) ids.add(id)
    }
  }

  // Copy existing conversations before switching the active folder. Keep the
  // source data intact until every file has been written successfully.
  for (const id of ids) {
    let data: StoryCharacterData | undefined = previousLocation
      ? undefined
      : legacyData[id] ? parsedCharacterData(legacyData[id]) : storyCharacterCache.get(id)
    if (previousLocation) {
      const result = await NativeStoryStorage.readStoryFile({ uri: previousLocation.uri, name: storyFileName(id) })
      if (result.content) data = parsedCharacterData(JSON.parse(result.content))
    }
    if (data) await NativeStoryStorage.writeStoryFile({ uri: nextLocation.uri, name: storyFileName(id), content: JSON.stringify(data) })
  }

  await NativeStoryStorage.setDirectory(nextLocation)
  for (const [id, value] of Object.entries(legacyData)) storyCharacterCache.set(id, parsedCharacterData(value))
  if (!previousLocation && Object.keys(legacyData).length) {
    try { localStorage.removeItem(STORY_DATA_KEY) } catch { /* The migrated files are already safely stored. */ }
  }
  return nextLocation
}

export function loadStoryMemoryForCharacter(characterId: string) {
  return loadStoryCharacterData(characterId).messages.slice(-24)
}

export async function loadWechatHistoryForCharacter(characterId: string): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  if (typeof indexedDB === 'undefined') return []
  return new Promise((resolve) => {
    let settled = false
    const finish = (messages: Array<{ role: 'user' | 'assistant'; content: string }>) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      resolve(messages)
    }
    // IndexedDB can stay pending (for example while another tab is upgrading it).
    // Memory is optional context, so never let it block story generation forever.
    const timeout = setTimeout(() => finish([]), 4000)
    let request: IDBOpenDBRequest
    try { request = indexedDB.open('mira-chat', 1) } catch { finish([]); return }
    request.onerror = () => finish([])
    request.onblocked = () => finish([])
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('messages')) request.result.createObjectStore('messages', { keyPath: 'id' })
    }
    request.onsuccess = () => {
      const database = request.result
      const storageId = characterId === 'mira' ? 'current' : `character:${characterId}`
      let get: IDBRequest
      try { get = database.transaction('messages', 'readonly').objectStore('messages').get(storageId) }
      catch { database.close(); finish([]); return }
      get.onerror = () => { database.close(); finish([]) }
      get.onsuccess = () => {
        const messages = Array.isArray(get.result?.messages) ? get.result.messages as Array<{ role?: unknown; content?: unknown; sentAt?: unknown }> : []
        database.close()
        finish(messages.filter((message): message is { role: 'user' | 'assistant'; content: string } =>
          (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string' && message.content.trim().length > 0,
        ).slice(-24).map(({ role, content }) => ({ role, content })))
      }
    }
  })
}
