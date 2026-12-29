import { getActiveAccount } from './accountStore'
import { readChatMessages, type StoredChatMessage } from './chatRecordSearch'

export type VectorMemorySettings = { embeddingApiUrl?: string; embeddingApiKey?: string; embeddingModel?: string }
export type MemoryArchiveSettings = { enabled: boolean; autoArchiveEnabled: boolean; archiveIntervalMessages: number; recentMessagesToSend: number; retrievalCount: number; similarityThreshold: number }
export type MemorySummary = { id: string; scope: string; roleId: string; content: string; vector: number[]; sourceMessageIds: string[]; startAt?: string; endAt?: string; importance: number; createdAt: number; updatedAt: number }
type ArchiveProgress = { scope: string; roleId: string; archivedMessageIds: string[]; lastArchivedMessageId?: string; updatedAt: number }
const DATABASE = 'mira-vector-memory'
const VERSION = 2
const SUMMARY_STORE = 'summaries'
const PROGRESS_STORE = 'progress'
const LEGACY_STORE = 'memories'
const archivingScopes = new Set<string>()

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(SUMMARY_STORE)) db.createObjectStore(SUMMARY_STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(PROGRESS_STORE)) db.createObjectStore(PROGRESS_STORE, { keyPath: 'scope' })
      if (!db.objectStoreNames.contains(LEGACY_STORE)) db.createObjectStore(LEGACY_STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开向量记忆存储'))
  })
}
export const memoryScope = (roleId: string) => `${getActiveAccount().id}:${roleId}`
const summaryId = (scope: string, ids: string[]) => `${scope}:summary:${ids[0]}:${ids.at(-1)}`
function embeddingsEndpoint(url: string) { const base = url.trim().replace(/\/+$/, ''); return `${base.endsWith('/v1') ? base : `${base}/v1`}/embeddings` }

export async function createEmbeddings(texts: string[], settings: VectorMemorySettings): Promise<number[][]> {
  if (!settings.embeddingApiUrl?.trim() || !settings.embeddingModel?.trim()) throw new Error('请先在 API 设置中填写向量记忆接口地址和模型')
  const response = await fetch(embeddingsEndpoint(settings.embeddingApiUrl), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(settings.embeddingApiKey?.trim() ? { Authorization: `Bearer ${settings.embeddingApiKey.trim()}` } : {}) }, body: JSON.stringify({ model: settings.embeddingModel.trim(), input: texts }) })
  if (!response.ok) throw new Error(`Embedding 接口返回 HTTP ${response.status}`)
  const payload = await response.json() as { data?: Array<{ index?: number; embedding?: number[] }> }
  const rows = payload.data ?? []
  if (rows.length !== texts.length || rows.some((item) => !Array.isArray(item.embedding))) throw new Error('Embedding 接口返回格式不兼容')
  return rows.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((item) => item.embedding!)
}

function cosine(a: number[], b: number[]) {
  let dot = 0, aa = 0, bb = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) { dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i] }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0
}
export function countArchivableMessages(messages: Array<{ role: string; content: string; error?: boolean }>) {
  return messages.filter((message) => !message.error && message.content.trim() && (message.role === 'user' || message.role === 'assistant')).length
}
function completeConversationBoundary(messages: Array<{ role: string; content: string; error?: boolean }>, targetCount: number) {
  let count = 0
  let lastUserIndex = -1
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]
    if (message.error || !message.content.trim()) continue
    if (message.role === 'user') lastUserIndex = i
    count++
    if (count >= targetCount && lastUserIndex >= 0 && messages.slice(i + 1).some((next) => !next.error && next.content.trim() && next.role === 'user')) return i + 1
  }
  return 0
}
async function getProgress(db: IDBDatabase, scope: string): Promise<ArchiveProgress> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(PROGRESS_STORE, 'readonly').objectStore(PROGRESS_STORE).get(scope)
    request.onsuccess = () => resolve(request.result as ArchiveProgress | undefined ?? { scope, roleId: scope.slice(scope.indexOf(':') + 1), archivedMessageIds: [], updatedAt: 0 })
    request.onerror = () => reject(request.error)
  })
}
export async function getMemoryState(roleId: string) {
  const scope = memoryScope(roleId)
  const db = await openDb()
  try {
    const [progress, summaries] = await Promise.all([
      getProgress(db, scope),
      new Promise<MemorySummary[]>((resolve, reject) => { const req = db.transaction(SUMMARY_STORE, 'readonly').objectStore(SUMMARY_STORE).getAll(); req.onsuccess = () => resolve((req.result as MemorySummary[]).filter((item) => item.scope === scope)); req.onerror = () => reject(req.error) }),
    ])
    return { progress, summaries: summaries.sort((a, b) => a.createdAt - b.createdAt) }
  } finally { db.close() }
}
export async function archiveConversation(roleId: string, messages: Array<{ id: string; role: string; content: string; sentAt?: string; error?: boolean }>, targetCount: number, chatRequest: (messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>, action: string) => Promise<string>, embeddingSettings: VectorMemorySettings) {
  const scope = memoryScope(roleId)
  if (archivingScopes.has(scope)) return { archived: 0, reason: 'in-progress' as const }
  archivingScopes.add(scope)
  let db: IDBDatabase | undefined
  try {
    db = await openDb()
    const progress = await getProgress(db, scope)
    const archived = new Set(progress.archivedMessageIds)
    const pending = messages.filter((message) => !archived.has(message.id) && !message.error && message.content.trim())
    const boundary = completeConversationBoundary(pending, Math.max(2, targetCount))
    if (!boundary) return { archived: 0, reason: 'not-ready' as const }
    const batch = pending.slice(0, boundary)
    const request = [{ role: 'system' as const, content: '请将下面的聊天记录整理成简洁、可读、便于长期记忆的摘要。保留重要事件、关系变化、承诺、偏好、人物与时间、未完成事项；区分确定事实与暂时计划，不要臆造，不要丢失因果关系。仅输出摘要正文。' }, { role: 'user' as const, content: batch.map((message) => `${message.role === 'user' ? '用户' : '角色'}${message.sentAt ? `（${message.sentAt}）` : ''}：${message.content}`).join('\n') }]
    const summaryText = (await chatRequest(request, '生成长期记忆摘要')).trim()
    if (!summaryText) throw new Error('摘要模型返回了空内容')
    // Text summaries are useful memories on their own. Keep the summary and
    // archive boundary even when the optional embedding provider is offline;
    // an empty vector can be indexed later from the management screen.
    let vector: number[] = []
    try { [vector] = await createEmbeddings([summaryText], embeddingSettings) }
    catch (cause) { console.warn('摘要已保存，但 Embedding 暂不可用；可稍后重建索引', cause) }
    const now = Date.now()
    const summary: MemorySummary = { id: summaryId(scope, batch.map((message) => message.id)), scope, roleId, content: summaryText, vector, sourceMessageIds: batch.map((message) => message.id), startAt: batch.find((message) => message.sentAt)?.sentAt, endAt: [...batch].reverse().find((message) => message.sentAt)?.sentAt, importance: 3, createdAt: now, updatedAt: now }
    const nextProgress: ArchiveProgress = { scope, roleId, archivedMessageIds: [...new Set([...progress.archivedMessageIds, ...summary.sourceMessageIds])], lastArchivedMessageId: summary.sourceMessageIds.at(-1), updatedAt: now }
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction([SUMMARY_STORE, PROGRESS_STORE], 'readwrite')
      tx.objectStore(SUMMARY_STORE).put(summary)
      tx.objectStore(PROGRESS_STORE).put(nextProgress)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('记忆归档保存失败'))
      tx.onabort = () => reject(tx.error ?? new Error('记忆归档事务已取消'))
    })
    return { archived: batch.length, summary }
  } finally { db?.close(); archivingScopes.delete(scope) }
}
export async function loadSummarySourceMessages(roleId: string, summaryIds: string[], limit = 8): Promise<StoredChatMessage[]> {
  const { summaries } = await getMemoryState(roleId)
  const ids = new Set(summaryIds)
  const sourceIds = new Set(summaries.filter((summary) => ids.has(summary.id)).flatMap((summary) => summary.sourceMessageIds))
  if (!sourceIds.size) return []
  const storageId = roleId === 'mira' ? 'current' : `character:${roleId}`
  const records = await readChatMessages(storageId)
  return records.filter((message) => sourceIds.has(message.id) && !message.error && message.content.trim()).slice(-Math.max(1, limit))
}
export async function generateMemorySummary(request: { apiUrl: string; apiKey?: string; model: string; temperature?: number }, messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>) {
  const base = request.apiUrl.trim().replace(/\/+$/, '')
  const endpoint = `${base.endsWith('/v1') ? base : `${base}/v1`}/chat/completions`
  const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(request.apiKey?.trim() ? { Authorization: `Bearer ${request.apiKey.trim()}` } : {}) }, body: JSON.stringify({ model: request.model, temperature: Math.min(0.3, request.temperature ?? 0.2), messages }) })
  if (!response.ok) throw new Error(`摘要请求失败：HTTP ${response.status}`)
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }> }
  const value = payload.choices?.[0]?.message?.content
  const summary = typeof value === 'string' ? value : value?.map((part) => part.text ?? '').join('') ?? ''
  if (!summary.trim()) throw new Error('摘要模型返回了空内容')
  return summary.trim()
}
export async function retrieveSummaries(roleId: string, query: string, settings: VectorMemorySettings, limit = 4, threshold = 0.35): Promise<Array<MemorySummary & { score: number }>> {
  if (!query.trim()) return []
  const { summaries } = await getMemoryState(roleId)
  if (!summaries.length) return []
  const [queryVector] = await createEmbeddings([query], settings)
  return summaries.filter((summary) => summary.vector?.length === queryVector.length && summary.vector.length > 0).map((summary) => ({ ...summary, score: cosine(queryVector, summary.vector) })).filter((item) => item.score >= threshold).sort((a, b) => (b.score * 0.75 + b.importance * 0.025 + b.createdAt / Date.now() * 0.05) - (a.score * 0.75 + a.importance * 0.025 + a.createdAt / Date.now() * 0.05)).slice(0, Math.max(1, limit))
}
export async function saveMemorySummary(_roleId: string, summary: MemorySummary) {
  const db = await openDb()
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(SUMMARY_STORE, 'readwrite'); tx.objectStore(SUMMARY_STORE).put({ ...summary, content: summary.content.trim(), updatedAt: Date.now() }); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }) } finally { db.close() }
}
export async function deleteMemorySummary(roleId: string, summaryIdValue: string) {
  const scope = memoryScope(roleId); const db = await openDb()
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction([SUMMARY_STORE, PROGRESS_STORE], 'readwrite'); const summaryRequest = tx.objectStore(SUMMARY_STORE).get(summaryIdValue); summaryRequest.onsuccess = () => { const summary = summaryRequest.result as MemorySummary | undefined; tx.objectStore(SUMMARY_STORE).delete(summaryIdValue); const get = tx.objectStore(PROGRESS_STORE).get(scope); get.onsuccess = () => { const progress = get.result as ArchiveProgress | undefined; if (progress && summary) tx.objectStore(PROGRESS_STORE).put({ ...progress, archivedMessageIds: progress.archivedMessageIds.filter((id) => !summary.sourceMessageIds.includes(id)), updatedAt: Date.now() }) } }; tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }) } finally { db.close() }
}
export async function rebuildMemoryVectors(roleId: string, settings: VectorMemorySettings) {
  const { summaries } = await getMemoryState(roleId)
  if (!summaries.length) return 0
  const vectors = await createEmbeddings(summaries.map((summary) => summary.content), settings)
  const db = await openDb()
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(SUMMARY_STORE, 'readwrite'); summaries.forEach((summary, index) => tx.objectStore(SUMMARY_STORE).put({ ...summary, vector: vectors[index], updatedAt: Date.now() })); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }) } finally { db.close() }
  return summaries.length
}
export async function deleteRoleMemories(roleId: string) {
  const scope = memoryScope(roleId); const db = await openDb()
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction([SUMMARY_STORE, PROGRESS_STORE], 'readwrite'); const store = tx.objectStore(SUMMARY_STORE); const req = store.getAll(); req.onsuccess = () => (req.result as MemorySummary[]).filter((item) => item.scope === scope).forEach((item) => store.delete(item.id)); tx.objectStore(PROGRESS_STORE).delete(scope); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }) } finally { db.close() }
}
