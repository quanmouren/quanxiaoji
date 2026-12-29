export type ApiConsoleMessage = { role: 'system' | 'user' | 'assistant'; content: string }
export type ApiTokenUsage = { promptTokens?: number; completionTokens?: number; totalTokens?: number }
export type ApiConsoleEntry = {
  id: string
  timestamp: string
  model: string
  endpoint: string
  action: string
  status: 'pending' | 'success' | 'error'
  requestMessages: ApiConsoleMessage[]
  response?: string
  error?: string
  httpStatus?: number
  tokenUsage?: ApiTokenUsage
}

const STORAGE_KEY = 'mira-api-console-logs'
const MAX_ENTRIES = 60

function readEntries(): ApiConsoleEntry[] {
  try {
    const entries = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as ApiConsoleEntry[]
    return Array.isArray(entries) ? entries : []
  } catch {
    return []
  }
}

function writeEntries(entries: ApiConsoleEntry[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)))
    window.dispatchEvent(new Event('mira-api-console-updated'))
  } catch {
    // Logging must never interrupt the chat request if browser storage is full.
  }
}

export function getApiConsoleEntries() {
  return readEntries().reverse()
}

export function startApiConsoleEntry(entry: Omit<ApiConsoleEntry, 'id' | 'timestamp' | 'status'>) {
  const id = globalThis.crypto?.randomUUID?.() ?? `api-log-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const nextEntry: ApiConsoleEntry = { ...entry, id, timestamp: new Date().toISOString(), status: 'pending' }
  writeEntries([...readEntries(), nextEntry])
  return id
}

export function finishApiConsoleEntry(id: string, result: Pick<ApiConsoleEntry, 'status' | 'response' | 'error' | 'httpStatus' | 'tokenUsage'>) {
  writeEntries(readEntries().map((entry) => entry.id === id ? { ...entry, ...result } : entry))
}

export function clearApiConsoleEntries() {
  writeEntries([])
}
