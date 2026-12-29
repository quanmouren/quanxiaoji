export type StoredChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  translation?: string
  time?: string
  sentAt?: string
  error?: boolean
}

export type ChatRecordKind = 'all' | 'image' | 'video' | 'file' | 'link'

export function readChatMessages(storageId: string): Promise<StoredChatMessage[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mira-chat', 1)
    request.onerror = () => reject(request.error ?? new Error('无法打开聊天记录数据库'))
    request.onsuccess = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('messages')) { database.close(); resolve([]); return }
      const transaction = database.transaction('messages', 'readonly')
      const get = transaction.objectStore('messages').get(storageId)
      get.onsuccess = () => {
        const value = get.result?.messages
        resolve(Array.isArray(value) ? value.filter((message): message is StoredChatMessage =>
          Boolean(message && typeof message.id === 'string' && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
        ) : [])
      }
      get.onerror = () => reject(get.error ?? new Error('无法读取聊天记录'))
      transaction.oncomplete = () => database.close()
      transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('读取聊天记录失败')) }
    }
  })
}

export function reliableMessageDate(message: StoredChatMessage): Date | null {
  if (!message.sentAt) return null
  const date = new Date(message.sentAt)
  return Number.isNaN(date.getTime()) ? null : date
}

export function messageDateKey(message: StoredChatMessage): string | null {
  const date = reliableMessageDate(message)
  return date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` : null
}

export function formatRecordDate(message: StoredChatMessage): string {
  const date = reliableMessageDate(message)
  return date ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date) : `时间未知${message.time ? `（${message.time}）` : ''}`
}

export function messageMatchesKind(message: StoredChatMessage, kind: ChatRecordKind): boolean {
  if (kind === 'all') return true
  const text = `${message.content}\n${message.translation ?? ''}`
  const urls = text.match(/https?:\/\/[^\s<>）)\]}]+/gi) ?? []
  if (kind === 'link') return urls.length > 0
  const extension = (url: string) => url.split(/[?#]/, 1)[0].toLowerCase().split('.').pop() ?? ''
  const extensions = urls.map(extension)
  if (kind === 'image') return /\[\[(?:image|sticker):[^\]]+\]\]/i.test(text) || extensions.some((ext) => ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp'].includes(ext))
  if (kind === 'video') return /\[\[video:[^\]]+\]\]/i.test(text) || extensions.some((ext) => ['mp4', 'mov', 'webm', 'm4v', 'avi'].includes(ext))
  return /\[\[file:[^\]]+\]\]/i.test(text) || extensions.some((ext) => ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip', 'rar', '7z', 'txt', 'csv'].includes(ext))
}

export function countCompletedChatRounds(messages: StoredChatMessage[]): number {
  let hasUserInRound = false
  let rounds = 0
  for (const message of messages) {
    if (message.error || !message.content.trim()) continue
    if (message.role === 'user') hasUserInRound = true
    else if (hasUserInRound) { rounds += 1; hasUserInRound = false }
  }
  return rounds
}

export function countChatLayers(messages: StoredChatMessage[]): number {
  return messages.filter((message) => !message.error && message.content.trim().length > 0).length
}
