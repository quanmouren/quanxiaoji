import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Bot, Check, Contact, FileText, MoreHorizontal, Music, Send, X } from 'lucide-react'
import './App.css'
import { useMessageScrollAnchor } from './useMessageScrollAnchor'
import UserAvatar from './UserAvatar'
import profileIcon from './assets/lts-profile.png'
import returnIcon from './assets/lts-return.png'
import replyIcon from './assets/dhuifu.png'
import emojiIcon from './assets/ltx-bqb.png'
import addIcon from './assets/ltx-jiahao.png'
import emojiPanelCloseIcon from './assets/lts-jp.png'
import albumFeatureIcon from './assets/lts-xiangce.png'
import videoCallFeatureIcon from './assets/lts-spth.png'
import locationFeatureIcon from './assets/lts-weizhi.png'
import voiceInputFeatureIcon from './assets/lst-yysr.png'
import transferFeatureIcon from './assets/lts-zz.png'
import redPacketFeatureIcon from './assets/lts-hb.png'
import cameraFeatureIcon from './assets/lts-ps.png'
import favoriteFeatureIcon from './assets/lts-sc.png'
import { loadEmojiGroups, saveEmojiGroups, type EmojiGroup, type EmojiSticker } from './emojiStore'
import { notifyChatReply } from './chatNotifications'
import { readDocxText, type LiveConversationUpdate } from './ChatHome'
import { formatTimeLabel, parseMessageDate, sameCalendarDay } from './chatTime'
import { buildReplyTimeContext, createReplyGuard, getReliableMessageDate, REPLY_REQUEST_MAX_AGE_MS } from './chatReplyContext'
import { TYPO_COMMUNICATION_GUIDANCE } from './typoCommunication'
import { MESSAGE_REFERENCE_GUIDANCE } from './messageReferenceGuidance'
import { buildConversationEvidenceContext, CONVERSATION_EVIDENCE_GUIDANCE } from './conversationEvidenceGuidance'
import { deduplicateReplyQuotes, parseReplyReferenceBlocks, validReplyQuoteTargets } from './replyReferences'
import { finishApiConsoleEntry, startApiConsoleEntry, type ApiConsoleMessage } from './apiConsole'
import { playActiveErrorNotificationSound, playActiveNotificationSound } from './notificationSounds'
import { loadStoryMemoryForCharacter } from './storyStore'
import { getActiveAccount, getAccountPersona } from './accountStore'
import { fetchCurrentWeather, formatWeatherContext, type UserWeatherLocation } from './userWeather'
import { loadWorldbooks } from './worldbookStorage'
import { archiveConversation, countArchivableMessages, getMemoryState, loadSummarySourceMessages, retrieveSummaries } from './vectorMemory'

type Message = { id: string; role: 'user' | 'assistant'; content: string; translation?: string; time: string; sentAt?: string; segmented?: boolean; error?: boolean; proactiveForUserMessageId?: string; quote?: { messageId: string; name: string; content: string } }
type ActiveWorldbookEntry = { bookTitle: string; comment: string; content: string; position: number; depth: number }
type SavedApiConfig = { apiUrl: string; apiKey: string; model: string; temperature: number; embeddingApiUrl?: string; embeddingApiKey?: string; embeddingModel?: string }
type AppProps = { onBack: () => void; onEditCharacter: () => void; onConversationUpdate?: (update: LiveConversationUpdate) => void; onOpenGroupSettings?: () => void; isActive?: boolean; pendingJumpMessageId?: string | null; onPendingJumpHandled?: () => void; conversationId?: string; conversationType?: 'direct' | 'group'; groupMemberCount?: number; characterName?: string; characterRealName?: string; characterNote?: string; displayName?: string; characterPersona?: string; characterPhoto?: string; characterEmojiGroupIds?: string[]; characterReplyMinCount?: number; characterReplyMaxCount?: number; characterWorldbookIds?: string[]; characterBilingualReplies?: boolean; vectorMemoryEnabled?: boolean; autoArchiveEnabled?: boolean; archiveIntervalMessages?: number; recentMessagesToSend?: number; memoryRetrievalCount?: number; memorySimilarityThreshold?: number; proactiveMessagesEnabled?: boolean; proactiveMinWaitMinutes?: number; proactiveMaxWaitMinutes?: number; userWeatherLocation?: UserWeatherLocation }
const API_CONFIG_KEY = 'mira-api-config'
const formatMessageDateTime = (date: Date) => new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(date)
const getComposerFeaturePage = (scrollLeft: number, pageWidth: number) => {
  if (pageWidth <= 0) return 0
  const position = Math.max(0, scrollLeft / pageWidth)
  const basePage = Math.floor(position)
  const page = basePage + (position - basePage > 0.4 ? 1 : 0)
  return Math.min(composerFeaturePages.length - 1, page)
}
const composerFeaturePages = [
  [
    { label: '相册', iconSrc: albumFeatureIcon }, { label: '拍摄', iconSrc: cameraFeatureIcon }, { label: '视频通话', iconSrc: videoCallFeatureIcon }, { label: '位置', iconSrc: locationFeatureIcon },
    { label: '红包', iconSrc: redPacketFeatureIcon }, { label: '收藏', iconSrc: favoriteFeatureIcon }, { label: '转账', iconSrc: transferFeatureIcon }, { label: '语音输入', iconSrc: voiceInputFeatureIcon },
  ],
  [
    { label: '收藏', iconSrc: favoriteFeatureIcon }, { label: '个人名片', Icon: Contact }, { label: '文件', Icon: FileText }, { label: '音乐', Icon: Music },
  ],
]
async function loadTriggeredWorldbookEntries(bookIds: string[], messages: Message[]): Promise<ActiveWorldbookEntry[]> {
  if (!bookIds.length) return []
  try {
    const stored = await loadWorldbooks<Record<string, unknown> & { id: string }>()
    const selectedBooks = stored.filter((book) => bookIds.includes(String(book.id)))
    const context = messages.map((message) => message.content).join('\n').toLocaleLowerCase()
      return selectedBooks.flatMap((book) => {
      const entries = Array.isArray(book.entries) ? book.entries : book.content ? [{ content: book.content, comment: book.title, key: [] }] : []
      return entries.flatMap((value) => {
        if (!value || typeof value !== 'object') return []
        const entry = value as Record<string, unknown>
        if (entry.enabled === false || entry.disable === true) return []
        const keys = Array.isArray(entry.keys) ? entry.keys.map(String) : Array.isArray(entry.key) ? entry.key.map(String) : typeof entry.key === 'string' ? entry.key.split(/[,，\n]/).map((key) => key.trim()) : []
        const secondaryKeys = Array.isArray(entry.secondaryKeys) ? entry.secondaryKeys.map(String) : Array.isArray(entry.keysecondary) ? entry.keysecondary.map(String) : Array.isArray(entry.secondary_keys) ? entry.secondary_keys.map(String) : []
        const constant = Boolean(entry.constant)
        const keyMatched = keys.some((key) => key.trim() && context.includes(key.trim().toLocaleLowerCase()))
        const selective = Boolean(entry.selective)
        const secondaryMatched = secondaryKeys.some((key) => key.trim() && context.includes(key.trim().toLocaleLowerCase()))
        if (!constant && (!keyMatched || (selective && secondaryKeys.length > 0 && !secondaryMatched))) return []
        const content = String(entry.content ?? '').trim()
        if (!content) return []
        return [{ bookTitle: String(book.title ?? '世界书'), comment: String(entry.comment ?? entry.name ?? ''), content, position: Number(entry.position) || 0, depth: Math.max(0, Number(entry.depth) || 0) }]
      })
    })
  } catch { return [] }
}
const createMessageId = () => typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `message-${Date.now()}-${Math.random().toString(36).slice(2)}`
const createLocalId = (prefix: string) => typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? `${prefix}-${crypto.randomUUID()}`
  : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
const normalizeMessageContent = (text: string) => text.replace(/(?:\\|\/)+n/g, '\n')
const normalizeForRepeatCheck = (text: string) => normalizeMessageContent(text)
  .replace(/\[\[sticker:[^\]]+\]\]/g, ' ')
  .normalize('NFKC')
  .toLocaleLowerCase()
  .replace(/[\s\p{P}\p{S}]+/gu, '')
const messageIsNearDuplicate = (candidate: string, previous: string) => {
  const left = normalizeForRepeatCheck(candidate)
  const right = normalizeForRepeatCheck(previous)
  if (!left || !right) return false
  if (left === right || left.includes(right) || right.includes(left)) return Math.min(left.length, right.length) >= 8
  if (Math.min(left.length, right.length) < 12) return false
  const shingles = (value: string) => new Set(Array.from({ length: Math.max(0, value.length - 2) }, (_, index) => value.slice(index, index + 3)))
  const leftShingles = shingles(left)
  const rightShingles = shingles(right)
  if (!leftShingles.size || !rightShingles.size) return false
  let overlap = 0
  for (const shingle of leftShingles) if (rightShingles.has(shingle)) overlap++
  return overlap / (leftShingles.size + rightShingles.size - overlap) >= 0.62
}
type ReplySegment = { content: string; translation?: string; quote?: NonNullable<Message['quote']> }
type QuoteTarget = NonNullable<Message['quote']>
const parseBilingualReply = (reply: string, quoteTargets: Map<string, QuoteTarget>): ReplySegment[] => {
  const normalized = normalizeMessageContent(reply).replace(/^```[^\n]*\n|\n```$/g, '').trim()
  const references = parseReplyReferenceBlocks(normalized, quoteTargets)
  const segments: ReplySegment[] = []
  for (const block of references) {
    const pattern = /\[\[bilingual\]\]([\s\S]*?)\[\[translation\]\]([\s\S]*?)\[\[\/bilingual\]\]/gi
    const matches = [...block.text.matchAll(pattern)]
    if (matches.length && matches.map((match) => ({ content: match[1].trim(), translation: match[2].trim() })).every((segment) => segment.content && segment.translation)) {
      segments.push(...matches.map((match) => ({ content: match[1].trim(), translation: match[2].trim(), ...(block.quote ? { quote: block.quote } : {}) })))
    } else {
      const clean = block.text.replace(/\[\[\/?bilingual\]\]|\[\[translation\]\]/gi, '').trim()
      if (clean) segments.push(...splitAssistantReply(clean).map((content) => ({ content, ...(block.quote ? { quote: block.quote } : {}) })))
    }
  }
  return segments
}
const parsePlainReplyWithReferences = (reply: string, quoteTargets: Map<string, QuoteTarget>): ReplySegment[] => {
  const normalized = normalizeMessageContent(reply).replace(/^```[^\n]*\n|\n```$/g, '').trim()
  return parseReplyReferenceBlocks(normalized, quoteTargets).flatMap((block) => splitAssistantReply(block.text)
    .filter(Boolean).map((content) => ({ content, ...(block.quote ? { quote: block.quote } : {}) })))
}
const isApiErrorMessage = (message: Message) => message.error === true || (message.role === 'assistant' && /^(?:API 请求失败|API 返回内容为空|请先在桌面「设置」|请求失败，请检查 API 配置|Failed to fetch|NetworkError)/i.test(message.content.trim()))
const formatGroupTitle = (name: string, memberCount: number) => {
  let cleanName = name.trim()
  const trailingCount = /\s*[（(]\s*\d+\s*[）)]\s*$/
  while (trailingCount.test(cleanName)) cleanName = cleanName.replace(trailingCount, '').trim()
  return `${cleanName}(${memberCount})`
}
const renderMessageText = (text: string, keyPrefix: string) => normalizeMessageContent(text).split(/\r\n|\r|\n/).flatMap((line, index) => [
  ...(index ? [<br key={`${keyPrefix}-break-${index}`}/>] : []),
  <span key={`${keyPrefix}-line-${index}`}>{line}</span>,
])
const splitAssistantReply = (reply: string): string[] => {
  const normalized = normalizeMessageContent(reply).trim()
  const segments: string[] = []
  let buffer = ''
  let cursor = 0
  const cleanSegment = (value: string) => value.trim().replace(/^[“”‘’「」『』"'\s]+|[“”‘’「」『』"'\s]+$/g, '').trim()
  for (const match of normalized.matchAll(/\[\[sticker:[^\]]+\]\]|\[\[message\]\]|[。！？.!?，,；;：:…]+[”’"'」』）】]*|\r\n|\r|\n/gi)) {
    const index = match.index ?? cursor
    buffer += normalized.slice(cursor, index)
    cursor = index + match[0].length
    if (match[0].startsWith('[[sticker:')) {
      const segment = cleanSegment(buffer)
      if (segment) segments.push(segment)
      buffer = ''
      segments.push(match[0])
    } else if (match[0].toLowerCase() === '[[message]]') {
      const segment = cleanSegment(buffer)
      if (segment) segments.push(segment)
      buffer = ''
    } else if (/^[。！？.!?，,；;：:…]+/.test(match[0])) {
      const segment = cleanSegment(buffer)
      if (segment) segments.push(segment)
      else {
        const emotionalPunctuation = match[0].match(/^[。！？]+/)
        if (emotionalPunctuation) segments.push(emotionalPunctuation[0])
      }
      buffer = ''
    } else {
      const segment = cleanSegment(buffer)
      if (segment) segments.push(segment)
      buffer = ''
    }
  }
  buffer += normalized.slice(cursor)
  const finalSegment = cleanSegment(buffer)
  if (finalSegment) segments.push(finalSegment)
  return segments.length ? segments : [normalized]
}
const splitAssistantMessage = (message: Message): Message[] => {
  if (message.role !== 'assistant' || message.segmented || isApiErrorMessage(message)) return [message]
  const segments = splitAssistantReply(message.content)
  return segments.length <= 1 ? [message] : segments.map((content, index) => ({ ...message, id: `${message.id}-part-${index + 1}`, content }))
}
function App({ onBack, onEditCharacter, onConversationUpdate, onOpenGroupSettings, isActive = true, pendingJumpMessageId = null, onPendingJumpHandled, conversationId = 'mira', conversationType = 'direct', groupMemberCount = 0, characterName = 'Mira', characterRealName = characterName, characterNote = '', displayName = characterName, characterPersona = '', characterPhoto = '', characterEmojiGroupIds = [], characterReplyMinCount = 2, characterReplyMaxCount = 4, characterWorldbookIds = [], characterBilingualReplies = false, vectorMemoryEnabled = false, autoArchiveEnabled = false, archiveIntervalMessages = 200, recentMessagesToSend = 40, memoryRetrievalCount = 4, memorySimilarityThreshold = 0.35, proactiveMessagesEnabled = false, proactiveMinWaitMinutes = 10, proactiveMaxWaitMinutes = 60, userWeatherLocation }: AppProps) {
  const [messages, commitMessages] = useState<Message[]>([])
  const messagesRef = useRef<Message[]>([])
  const replyController = useRef<AbortController | null>(null)
  const activeReplyGuard = useRef<ReturnType<typeof createReplyGuard> | null>(null)
  // Keep request guards current even before React has rendered a local edit/send.
  const setMessages = useCallback((update: Message[] | ((current: Message[]) => Message[])) => {
    const next = typeof update === 'function' ? update(messagesRef.current) : update
    messagesRef.current = next
    if (activeReplyGuard.current?.isStale(next)) replyController.current?.abort()
    commitMessages(next)
  }, [])
  const [loadedStorageId, setLoadedStorageId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [replyTarget, setReplyTarget] = useState<Message | null>(null)
  const [typing, setTyping] = useState(false)
  const typingRef = useRef(false)
  useEffect(() => () => { replyController.current?.abort() }, [])
  const proactiveExhaustedSourceId = useRef<string | null>(null)
  const proactiveAttemptedUserMessageIds = useRef(new Set<string>())
  const proactiveScheduleRef = useRef<{ storageId: string; sourceMessageId: string; anchor: number; resumeToken: number } | null>(null)
  const proactiveWasInactive = useRef(true)
  const [proactiveResumeToken, setProactiveResumeToken] = useState(0)
  const requestAIReplyRef = useRef<((sourceMessages?: Message[], proactive?: boolean) => Promise<void>) | null>(null)
  const [activeMessageMenu, setActiveMessageMenu] = useState<string | null>(null)
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null)
  const [showAllMessages, setShowAllMessages] = useState(false)
  const [multiSelect, commitMultiSelect] = useState(false)
  const multiSelectRef = useRef(false)
  const [selectedMessageIds, setSelectedMessageIds] = useState<string[]>([])
  const [expandedTranslations, setExpandedTranslations] = useState<string[]>([])
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [emojiPanelOpen, setEmojiPanelOpen] = useState(false)
  const [composerFeaturePanelOpen, setComposerFeaturePanelOpen] = useState(false)
  const [composerFeaturePage, setComposerFeaturePage] = useState(0)
  const composerFeatureTrack = useRef<HTMLDivElement>(null)
  const composerFeatureSettleTimer = useRef<number | null>(null)
  const [emojiGroups, setEmojiGroups] = useState<EmojiGroup[]>([{ id: 'favorites', name: '收藏', stickers: [] }])
  const [emojiLibraryLoaded, setEmojiLibraryLoaded] = useState(false)
  const [selectedEmojiGroupId, setSelectedEmojiGroupId] = useState('favorites')
  const [emojiGroupMenuOpen, setEmojiGroupMenuOpen] = useState(false)
  const [activeStickerMenuId, setActiveStickerMenuId] = useState<string | null>(null)
  const [stickerSelectionMode, setStickerSelectionMode] = useState(false)
  const [selectedStickerIds, setSelectedStickerIds] = useState<string[]>([])
  const [emojiImportOpen, setEmojiImportOpen] = useState(false)
  const [emojiImportName, setEmojiImportName] = useState('')
  const [emojiImportUrl, setEmojiImportUrl] = useState('')
  const [emojiImportGroupId, setEmojiImportGroupId] = useState('favorites')
  const [emojiImportGroupName, setEmojiImportGroupName] = useState('')
  const [emojiImportFiles, setEmojiImportFiles] = useState<File[]>([])
  const [emojiImportError, setEmojiImportError] = useState('')
  const lastReplyTargetCount = useRef<number | null>(null)
  const [batchEmojiImportOpen, setBatchEmojiImportOpen] = useState(false)
  const [batchEmojiImportText, setBatchEmojiImportText] = useState('')
  const [batchEmojiImportGroupId, setBatchEmojiImportGroupId] = useState('favorites')
  const [batchEmojiImportGroupName, setBatchEmojiImportGroupName] = useState('')
  const [batchEmojiImportError, setBatchEmojiImportError] = useState('')
  const [editingEmojiStickerId, setEditingEmojiStickerId] = useState<string | null>(null)
  const [editEmojiStickerName, setEditEmojiStickerName] = useState('')
  const [editEmojiStickerGroupId, setEditEmojiStickerGroupId] = useState('favorites')
  const [editEmojiStickerUrl, setEditEmojiStickerUrl] = useState('')
  const [editEmojiStickerError, setEditEmojiStickerError] = useState('')
  const composerInput = useRef<HTMLInputElement>(null)
  const emojiFileInput = useRef<HTMLInputElement>(null)
  const batchEmojiFileInput = useRef<HTMLInputElement>(null)
  const emojiLongPressTimer = useRef<number | null>(null)
  const emojiLongPressFired = useRef(false)
  const lastTouchSendAt = useRef(0)
  const messageList = useRef<HTMLElement>(null)
  const chatPhone = useRef<HTMLDivElement>(null)
  const keyboardViewportBaseline = useRef(window.visualViewport?.height ?? window.innerHeight)
  const suppressNextAutoScroll = useRef(false)
  const captureSelectionAnchor = useMessageScrollAnchor(messageList, multiSelect)
  const setMultiSelect = (enabled: boolean) => {
    captureSelectionAnchor()
    suppressNextAutoScroll.current = true
    multiSelectRef.current = enabled
    commitMultiSelect(enabled)
    if (enabled) {
      composerInput.current?.blur()
      setEmojiPanelOpen(false)
      setComposerFeaturePanelOpen(false)
    }
  }
  const quoteHighlightTimer = useRef<number | null>(null)
  const longPressTimer = useRef<number | null>(null)
  const longPressOrigin = useRef<{ x: number; y: number } | null>(null)
  const storageId = conversationType === 'group' ? `group:${conversationId}` : conversationId === 'mira' ? 'current' : `character:${conversationId}`
  const characterQuoteName = characterNote.trim() || characterName
  const quoteSenderName = (message: Message) => message.role === 'user'
    ? localStorage.getItem('mira-profile-nickname')?.trim() || 'User'
    : characterQuoteName
  const displayedQuoteSenderName = (quote: NonNullable<Message['quote']>) => {
    const originalMessage = messages.find((candidate) => candidate.id === quote.messageId)
    return originalMessage ? quoteSenderName(originalMessage) : quote.name
  }

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') setProactiveResumeToken((token) => token + 1)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])
  const visible = useMemo(() => messages
    .map((message) => ({ ...message, content: normalizeMessageContent(message.content) }))
    .filter((message) => message.content.trim().length > 0)
    .map((message) => ({ ...message, parsedDate: parseMessageDate(message) }))
    .sort((a, b) => a.parsedDate.getTime() - b.parsedDate.getTime())
    .slice(showAllMessages ? 0 : -50), [messages, showAllMessages])
  const latestAssistantTurnIds = useMemo(() => {
    const chronological = [...messages]
    let start = chronological.length
    while (start > 0 && chronological[start - 1].role === 'assistant') start -= 1
    return new Set(chronological.slice(start).map((message) => message.id))
  }, [messages])

  useEffect(() => () => {
    if (quoteHighlightTimer.current !== null) window.clearTimeout(quoteHighlightTimer.current)
  }, [])

  useEffect(() => {
    setMessages((current) => {
      const cleaned = current
        .map((message) => ({ ...message, content: normalizeMessageContent(message.content) }))
        .filter((message) => message.content.trim().length > 0)
      return cleaned.length !== current.length || cleaned.some((message, index) => message.content !== current[index]?.content) ? cleaned : current
    })
  }, [messages, setMessages])

  useEffect(() => {
    setMessages([])
    setLoadedStorageId(null)
    const request = indexedDB.open('mira-chat', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('messages', { keyPath: 'id' })
    request.onsuccess = () => {
      const get = request.result.transaction('messages', 'readonly').objectStore('messages').get(storageId)
      get.onsuccess = () => {
        const storedMessages = ((get.result?.messages as Message[] | undefined) ?? [])
          .map((message) => ({ ...message, content: normalizeMessageContent(message.content) }))
          .filter((message) => message.content.trim().length > 0)
          .flatMap(splitAssistantMessage)
        setMessages((current) => [...new Map([...storedMessages, ...current].flatMap(splitAssistantMessage).map((message) => [message.id, message])).values()])
        setLoadedStorageId(storageId)
      }
    }
  }, [storageId, setMessages])

  useEffect(() => {
    if (loadedStorageId !== storageId) return
    const request = indexedDB.open('mira-chat', 1)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('messages', 'readwrite')
      transaction.objectStore('messages').put({ id: storageId, messages })
      transaction.oncomplete = () => {
        database.close()
        window.dispatchEvent(new CustomEvent('mira-chat-messages-updated', { detail: { storageId } }))
      }
      transaction.onerror = () => database.close()
    }
    request.onerror = () => console.warn('保存聊天记录失败', request.error)
  }, [messages, loadedStorageId, storageId])
  useEffect(() => {
    if (loadedStorageId !== storageId) return
    const latest = messages.reduce<{ message: Message; timestamp: number } | null>((current, message) => {
      const timestamp = parseMessageDate(message).getTime()
      return !current || timestamp > current.timestamp ? { message, timestamp } : current
    }, null)
    onConversationUpdate?.({ storageId, preview: latest?.message.content ?? '', lastMessageAt: latest?.timestamp, typing, assistantMessageCount: messages.filter((message) => message.role === 'assistant').length })
  }, [messages, loadedStorageId, storageId, typing, onConversationUpdate])

  useEffect(() => {
    let mounted = true
    void loadEmojiGroups().then((groups) => {
      if (!mounted) return
      const normalized = groups.some((group) => group.id === 'favorites') ? groups : [{ id: 'favorites', name: '收藏', stickers: [] }, ...groups]
      setEmojiGroups(normalized)
      if (!normalized.some((group) => group.id === selectedEmojiGroupId)) setSelectedEmojiGroupId(normalized[0]?.id ?? 'favorites')
      setEmojiLibraryLoaded(true)
    }).catch(() => { if (mounted) setEmojiLibraryLoaded(true) })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (emojiLibraryLoaded) void saveEmojiGroups(emojiGroups).catch(() => window.alert('表情数据保存失败，请检查设备存储空间'))
  }, [emojiGroups, emojiLibraryLoaded])

  useEffect(() => {
    const list = messageList.current
    if (!list) return
    const walker = document.createTreeWalker(list, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text)
    for (const node of textNodes) {
      if (node.parentElement?.closest('.bubble')) continue
      const text = node.textContent ?? ''
      const cleaned = text.replace(/(?:\\|\/)+n/g, '')
      if (cleaned !== text) {
        if (cleaned.trim()) node.textContent = cleaned
        else node.remove()
      }
    }
    if (suppressNextAutoScroll.current) suppressNextAutoScroll.current = false
    else if (!multiSelectRef.current) {
      const frame = requestAnimationFrame(() => {
        if (!multiSelectRef.current) list.scrollTop = list.scrollHeight
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [visible, typing])

  useEffect(() => {
    if (!isActive || loadedStorageId !== storageId) return
    let firstFrame = 0
    let secondFrame = 0
    const scrollToLatest = () => {
      const list = messageList.current
      if (!multiSelectRef.current && list?.getClientRects().length) list.scrollTop = list.scrollHeight
    }
    firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(scrollToLatest)
    })
    const settleTimer = window.setTimeout(scrollToLatest, 120)
    return () => {
      cancelAnimationFrame(firstFrame)
      cancelAnimationFrame(secondFrame)
      window.clearTimeout(settleTimer)
    }
  }, [isActive, loadedStorageId, storageId])

  useEffect(() => {
    const phone = chatPhone.current
    if (!phone) return
    const viewport = window.visualViewport
    let scrollFrame = 0
    let settleTimer = 0
    const scrollToLatest = () => {
      cancelAnimationFrame(scrollFrame)
      scrollFrame = requestAnimationFrame(() => {
        const list = messageList.current
        if (list && !multiSelectRef.current) list.scrollTop = list.scrollHeight
      })
    }
    const updateViewport = () => {
      const height = viewport?.height ?? window.innerHeight
      const inputFocused = document.activeElement === composerInput.current
      if (!inputFocused) keyboardViewportBaseline.current = Math.max(keyboardViewportBaseline.current, height)
      const keyboardOpen = inputFocused && keyboardViewportBaseline.current - height > 80
      if (keyboardOpen) {
        phone.style.setProperty('--chat-visible-height', `${height}px`)
        phone.classList.add('chat-keyboard-open')
        scrollToLatest()
        window.clearTimeout(settleTimer)
        settleTimer = window.setTimeout(scrollToLatest, 180)
      } else {
        phone.classList.remove('chat-keyboard-open')
        phone.style.removeProperty('--chat-visible-height')
      }
    }
    const handleFocus = () => {
      keyboardViewportBaseline.current = Math.max(keyboardViewportBaseline.current, viewport?.height ?? window.innerHeight)
      window.setTimeout(updateViewport, 50)
    }
    const handleBlur = () => { window.setTimeout(updateViewport, 50) }
    viewport?.addEventListener('resize', updateViewport)
    window.addEventListener('resize', updateViewport)
    composerInput.current?.addEventListener('focus', handleFocus)
    composerInput.current?.addEventListener('blur', handleBlur)
    updateViewport()
    return () => {
      viewport?.removeEventListener('resize', updateViewport)
      window.removeEventListener('resize', updateViewport)
      composerInput.current?.removeEventListener('focus', handleFocus)
      composerInput.current?.removeEventListener('blur', handleBlur)
      window.clearTimeout(settleTimer)
      cancelAnimationFrame(scrollFrame)
      phone.classList.remove('chat-keyboard-open')
      phone.style.removeProperty('--chat-visible-height')
    }
  }, [])

  const sendLocalMessage = (inputValue = draft) => {
    const text = inputValue.trim()
    if (!text) return
    const sentAt = new Date()
    const time = `${String(sentAt.getHours()).padStart(2, '0')}:${String(sentAt.getMinutes()).padStart(2, '0')}`
    const userMessage: Message = { id: createMessageId(), role: 'user', content: text, time, sentAt: sentAt.toISOString(), quote: replyTarget ? { messageId: replyTarget.id, name: quoteSenderName(replyTarget), content: replyTarget.content } : undefined }
    setMessages((current) => [...current, userMessage])
    setDraft('')
    setReplyTarget(null)
  }

  const encodeComposerText = (displayText: string) => {
    const stickerTokens = [...draft.matchAll(/\[\[sticker:[^\]]+\]\]/g)].map((match) => match[0])
    let tokenIndex = 0
    return displayText.replace(/\[表情\]/g, () => stickerTokens[tokenIndex++] ?? '[表情]')
  }

  const sendFromButton = () => {
    const value = encodeComposerText(composerInput.current?.value ?? draft)
    if (!value.trim()) return
    sendLocalMessage(value)
    requestAnimationFrame(() => composerInput.current?.focus({ preventScroll: true }))
  }

  const sendFromTouch = () => {
    lastTouchSendAt.current = Date.now()
    sendFromButton()
  }

  const sendFromClick = () => {
    if (Date.now() - lastTouchSendAt.current < 800) return
    sendFromButton()
  }

  const toggleComposerFeaturePanel = () => {
    setComposerFeaturePanelOpen((open) => !open)
    setComposerFeaturePage(0)
    setEmojiPanelOpen(false)
  }

  const handleComposerAddTouch = () => {
    lastTouchSendAt.current = Date.now()
    if (draft.trim()) sendFromTouch()
    else toggleComposerFeaturePanel()
  }

  const handleComposerAddClick = () => {
    if (Date.now() - lastTouchSendAt.current < 800) return
    if (draft.trim()) sendFromClick()
    else toggleComposerFeaturePanel()
  }

  const clearLongPress = () => {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current)
    longPressTimer.current = null
    longPressOrigin.current = null
  }

  const beginMessageLongPress = (event: ReactPointerEvent<HTMLDivElement>, messageId: string) => {
    if (multiSelect || (event.pointerType === 'mouse' && event.button !== 0)) return
    clearLongPress()
    longPressOrigin.current = { x: event.clientX, y: event.clientY }
    longPressTimer.current = window.setTimeout(() => {
      setActiveMessageMenu(messageId)
      longPressTimer.current = null
    }, 500)
  }

  const moveMessageLongPress = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = longPressOrigin.current
    if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 12) clearLongPress()
  }

  const toggleMessageSelection = (messageId: string) => {
    setSelectedMessageIds((current) => current.includes(messageId) ? current.filter((id) => id !== messageId) : [...current, messageId])
  }

  const jumpToQuotedMessage = (messageId: string) => {
    const list = messageList.current
    const scrollToTarget = () => {
      const target = list && [...list.querySelectorAll<HTMLElement>('[data-message-id]')].find((element) => element.dataset.messageId === messageId)
      if (!target) return false
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (quoteHighlightTimer.current !== null) window.clearTimeout(quoteHighlightTimer.current)
      setHighlightedMessageId(null)
      quoteHighlightTimer.current = window.setTimeout(() => {
        setHighlightedMessageId(messageId)
        quoteHighlightTimer.current = window.setTimeout(() => {
          setHighlightedMessageId((current) => current === messageId ? null : current)
          quoteHighlightTimer.current = null
        }, 2500)
      }, 350)
      return true
    }
    if (scrollToTarget()) return
    if (messages.some((message) => message.id === messageId) && !showAllMessages) {
      suppressNextAutoScroll.current = true
      setShowAllMessages(true)
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!scrollToTarget()) window.alert('暂时无法定位到这条引用消息，请稍后重试')
      }))
      return
    }
    if (!messages.some((message) => message.id === messageId)) window.alert('这条引用消息已不存在')
    else window.alert('暂时无法定位到这条引用消息，请稍后重试')
  }

  useEffect(() => {
    if (!pendingJumpMessageId || loadedStorageId !== storageId || !isActive) return
    jumpToQuotedMessage(pendingJumpMessageId)
    onPendingJumpHandled?.()
  }, [isActive, loadedStorageId, messages, onPendingJumpHandled, pendingJumpMessageId, showAllMessages, storageId])

  useEffect(() => {
    const onJumpToMessage = (event: Event) => {
      const messageId = (event as CustomEvent<{ messageId?: string }>).detail?.messageId
      if (messageId) jumpToQuotedMessage(messageId)
    }
    window.addEventListener('miru-jump-to-message', onJumpToMessage)
    return () => window.removeEventListener('miru-jump-to-message', onJumpToMessage)
  })

  const deleteMessage = (messageId: string) => {
    setMessages((current) => current.filter((message) => message.id !== messageId))
    setSelectedMessageIds((current) => current.filter((id) => id !== messageId))
    setActiveMessageMenu(null)
  }

  const beginMessageEdit = (messageId: string) => {
    const message = messages.find((item) => item.id === messageId)
    if (!message) return
    setEditDraft(message.content)
    setEditingMessageId(messageId)
    setActiveMessageMenu(null)
  }

  const beginMessageQuote = (messageId: string) => {
    const message = messages.find((item) => item.id === messageId)
    if (!message) return
    setReplyTarget(message)
    setActiveMessageMenu(null)
    requestAnimationFrame(() => composerInput.current?.focus({ preventScroll: true }))
  }

  const saveMessageEdit = () => {
    if (!editDraft.trim() || !editingMessageId) return
    setMessages((current) => current.map((message) => message.id === editingMessageId ? { ...message, content: editDraft.trim() } : message))
    setEditingMessageId(null)
    setEditDraft('')
  }

  const deleteSelectedMessages = () => {
    if (!selectedMessageIds.length) return
    setMultiSelect(false)
    const selected = new Set(selectedMessageIds)
    setMessages((current) => current.filter((message) => !selected.has(message.id)))
    setSelectedMessageIds([])
  }

  const selectedEmojiGroup = emojiGroups.find((group) => group.id === selectedEmojiGroupId) ?? emojiGroups[0]
  const emojiStickerSources = new Map(emojiGroups.flatMap((group) => group.stickers.map((sticker) => [sticker.id, sticker.src] as const)))
  const serializeMessageForAI = (content: string) => content.replace(/\[\[sticker:([^\]]+)\]\]/g, (_token, stickerId: string) => {
    const sticker = emojiGroups.flatMap((group) => group.stickers).find((item) => item.id === stickerId)
    return `【表情包：${sticker?.name?.trim() || '表情'}】`
  })
  const sendStickerMessage = (sticker: EmojiSticker) => {
    const sentAt = new Date()
    const time = `${String(sentAt.getHours()).padStart(2, '0')}:${String(sentAt.getMinutes()).padStart(2, '0')}`
    const userMessage: Message = { id: createMessageId(), role: 'user', content: `[[sticker:${sticker.id}]]`, time, sentAt: sentAt.toISOString(), quote: replyTarget ? { messageId: replyTarget.id, name: quoteSenderName(replyTarget), content: replyTarget.content } : undefined }
    setMessages((current) => [...current, userMessage])
    setReplyTarget(null)
    setActiveStickerMenuId(null)
  }
  const createEmojiGroup = () => {
    const name = window.prompt('请输入新分组名称')?.trim()
    if (!name) return
    const group = { id: createLocalId('group'), name, stickers: [] }
    setEmojiGroups((current) => [...current, group])
    setSelectedEmojiGroupId(group.id)
  }
  const renameEmojiGroup = () => {
    if (!selectedEmojiGroup) return
    const name = window.prompt('修改分组名称', selectedEmojiGroup.name)?.trim()
    if (name) setEmojiGroups((current) => current.map((group) => group.id === selectedEmojiGroup.id ? { ...group, name } : group))
  }
  const deleteEmojiGroup = () => {
    if (!selectedEmojiGroup || emojiGroups.length <= 1) return
    if (!window.confirm(`删除“${selectedEmojiGroup.name}”分组及其中的表情？`)) return
    const next = emojiGroups.filter((group) => group.id !== selectedEmojiGroup.id)
    setEmojiGroups(next)
    setSelectedEmojiGroupId(next[0].id)
    setActiveStickerMenuId(null)
  }
  const openEmojiImporter = () => {
    setEmojiImportName('')
    setEmojiImportUrl('')
    setEmojiImportGroupId(selectedEmojiGroupId)
    setEmojiImportGroupName('')
    setEmojiImportFiles([])
    setEmojiImportError('')
    setEmojiImportOpen(true)
  }
  const openBatchEmojiImporter = () => {
    setBatchEmojiImportText('')
    setBatchEmojiImportGroupId(selectedEmojiGroupId)
    setBatchEmojiImportGroupName('')
    setBatchEmojiImportError('')
    setBatchEmojiImportOpen(true)
  }
  const readBatchEmojiFile = async (file?: File) => {
    if (!file) return
    try {
      const isDocx = file.name.toLowerCase().endsWith('.docx')
      setBatchEmojiImportText(isDocx ? await readDocxText(file) : await file.text())
      setBatchEmojiImportError('')
    } catch {
      setBatchEmojiImportError('文件读取失败，请选择有效的 DOCX 或 TXT 文件')
    }
  }
  const importBatchEmojiContent = async () => {
    const entries: Array<{ name: string; src: string }> = []
    const errors: string[] = []
    const lines = batchEmojiImportText.split(/\r\n|\r|\n/)
    lines.forEach((rawLine, index) => {
      const line = rawLine.trim()
      if (!line) return
      const match = line.match(/^(.+?)[：:]\s*(https?:\/\/\S+)$/i)
      if (!match) {
        errors.push(`第 ${index + 1} 行：格式错误`)
        return
      }
      const name = match[1].trim()
      try {
        const parsed = new URL(match[2])
        if (!name || !parsed.hostname || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) throw new Error()
        entries.push({ name, src: parsed.href })
      } catch {
        errors.push(`第 ${index + 1} 行：名称或 URL 无效`)
      }
    })
    if (!entries.length) {
      setBatchEmojiImportError(errors.length ? `没有可导入的有效条目。${errors.slice(0, 8).join('；')}` : '请粘贴或导入表情名称与 URL，每行一条')
      return
    }
    let targetGroupId = batchEmojiImportGroupId
    let newGroup: EmojiGroup | null = null
    if (batchEmojiImportGroupId === '__new__') {
      const name = batchEmojiImportGroupName.trim()
      if (!name) {
        setBatchEmojiImportError('请输入新分组名称')
        return
      }
      newGroup = { id: createLocalId('group'), name, stickers: [] }
      targetGroupId = newGroup.id
    }
    const imported = entries.map(({ name, src }) => ({ id: createLocalId('sticker'), name, src }))
    const nextGroups = (newGroup ? [...emojiGroups, newGroup] : emojiGroups).map((group) => group.id === targetGroupId
      ? { ...group, stickers: [...group.stickers, ...imported] }
      : group)
    try {
      await saveEmojiGroups(nextGroups)
      setEmojiGroups(nextGroups)
      setSelectedEmojiGroupId(targetGroupId)
      setBatchEmojiImportOpen(false)
      setBatchEmojiImportError('')
      const skipped = errors.length ? `\n\n已跳过错误条目：\n${errors.slice(0, 8).join('\n')}${errors.length > 8 ? `\n另有 ${errors.length - 8} 条未显示` : ''}` : ''
      window.alert(`成功导入 ${imported.length} 个表情。${skipped}`)
    } catch {
      setBatchEmojiImportError('表情保存失败，请检查设备存储空间后重试')
    }
  }
  const importEmojiContent = async () => {
    const url = emojiImportUrl.trim()
    let validUrl = ''
    if (url) {
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error()
        validUrl = parsed.href
      } catch {
        setEmojiImportError('请输入有效的 http 或 https 图片 URL')
        return
      }
    }
    const files = emojiImportFiles.filter((file) => file.type.startsWith('image/'))
    if (!validUrl && files.length === 0) {
      setEmojiImportError('请填写表情 URL 或选择本地图片')
      return
    }
    if (validUrl && !emojiImportName.trim()) {
      setEmojiImportError('通过 URL 导入时，请填写表情名称')
      return
    }
    let targetGroupId = emojiImportGroupId
    let newGroup: EmojiGroup | null = null
    if (emojiImportGroupId === '__new__') {
      const name = emojiImportGroupName.trim()
      if (!name) { setEmojiImportError('请输入新分组名称'); return }
      newGroup = { id: createLocalId('group'), name, stickers: [] }
      targetGroupId = newGroup.id
    }
    try {
      const importedFiles = await Promise.all(files.map((file) => new Promise<EmojiSticker>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => typeof reader.result === 'string' ? resolve({ id: createLocalId('sticker'), name: emojiImportName.trim() || file.name.replace(/\.[^.]+$/, ''), src: reader.result }) : reject(new Error('图片读取失败'))
        reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'))
        reader.readAsDataURL(file)
      })))
      const imported = [...(validUrl ? [{ id: createLocalId('sticker'), name: emojiImportName.trim(), src: validUrl }] : []), ...importedFiles]
      setEmojiGroups((current) => {
        const groups = newGroup ? [...current, newGroup] : current
        return groups.map((group) => group.id === targetGroupId ? { ...group, stickers: [...group.stickers, ...imported] } : group)
      })
      setSelectedEmojiGroupId(targetGroupId)
      setEmojiImportOpen(false)
      setEmojiImportError('')
    } catch {
      setEmojiImportError('图片导入失败，请检查文件或设备存储空间')
    }
  }
  const toggleStickerFavorite = (sticker: EmojiSticker) => {
    setEmojiGroups((current) => {
      const favorites = current.find((group) => group.id === 'favorites')
      if (favorites) return current.map((group) => group.id === 'favorites' && !group.stickers.some((item) => item.id === sticker.id) ? { ...group, stickers: [...group.stickers, sticker] } : group)
      return [{ id: 'favorites', name: '收藏', stickers: [sticker] }, ...current]
    })
    setActiveStickerMenuId(null)
  }
  const moveStickerToGroup = (sticker: EmojiSticker, targetGroupId: string) => {
    setEmojiGroups((current) => current.map((group) => {
      if (group.id === selectedEmojiGroupId) return { ...group, stickers: group.stickers.filter((item) => item.id !== sticker.id) }
      if (group.id === targetGroupId && !group.stickers.some((item) => item.id === sticker.id)) return { ...group, stickers: [...group.stickers, sticker] }
      return group
    }))
    setActiveStickerMenuId(null)
  }
  const deleteSticker = (stickerId: string) => {
    setEmojiGroups((current) => current.map((group) => group.id === selectedEmojiGroupId ? { ...group, stickers: group.stickers.filter((sticker) => sticker.id !== stickerId) } : group))
    setActiveStickerMenuId(null)
  }
  const toggleStickerSelection = (stickerId: string) => setSelectedStickerIds((current) => current.includes(stickerId) ? current.filter((id) => id !== stickerId) : [...current, stickerId])
  const selectCurrentEmojiGroup = () => {
    if (!selectedEmojiGroup) return
    setStickerSelectionMode(true)
    setSelectedStickerIds(selectedEmojiGroup.stickers.map((sticker) => sticker.id))
    setActiveStickerMenuId(null)
  }
  const finishStickerSelection = () => { setStickerSelectionMode(false); setSelectedStickerIds([]); setActiveStickerMenuId(null) }
  const deleteSelectedStickers = () => {
    if (!selectedStickerIds.length) return
    if (!window.confirm(`删除选中的 ${selectedStickerIds.length} 个表情？`)) return
    const selectedIds = new Set(selectedStickerIds)
    setEmojiGroups((current) => current.map((group) => group.id === selectedEmojiGroupId ? { ...group, stickers: group.stickers.filter((sticker) => !selectedIds.has(sticker.id)) } : group))
    finishStickerSelection()
  }
  const moveSelectedStickers = (targetGroupId: string) => {
    const selectedIds = new Set(selectedStickerIds)
    const stickers = selectedEmojiGroup?.stickers.filter((sticker) => selectedIds.has(sticker.id)) ?? []
    if (!stickers.length || targetGroupId === selectedEmojiGroupId) return
    setEmojiGroups((current) => current.map((group) => {
      if (group.id === selectedEmojiGroupId) return { ...group, stickers: group.stickers.filter((sticker) => !selectedIds.has(sticker.id)) }
      if (group.id === targetGroupId) {
        const existingIds = new Set(group.stickers.map((sticker) => sticker.id))
        return { ...group, stickers: [...group.stickers, ...stickers.filter((sticker) => !existingIds.has(sticker.id))] }
      }
      return group
    }))
    finishStickerSelection()
  }
  const beginStickerEdit = (sticker: EmojiSticker) => {
    setEditingEmojiStickerId(sticker.id)
    setEditEmojiStickerName(sticker.name ?? '')
    setEditEmojiStickerGroupId(selectedEmojiGroupId)
    setEditEmojiStickerUrl(/^https?:\/\//i.test(sticker.src) ? sticker.src : '')
    setEditEmojiStickerError('')
    setActiveStickerMenuId(null)
  }
  const saveStickerEdit = () => {
    const sticker = selectedEmojiGroup?.stickers.find((item) => item.id === editingEmojiStickerId)
    if (!sticker) return
    const name = editEmojiStickerName.trim()
    if (!name) { setEditEmojiStickerError('请输入表情名称'); return }
    if (!emojiGroups.some((group) => group.id === editEmojiStickerGroupId)) { setEditEmojiStickerError('请选择有效分组'); return }
    let sourceUrl = ''
    if (editEmojiStickerUrl.trim()) {
      try {
        const parsed = new URL(editEmojiStickerUrl.trim())
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error()
        sourceUrl = parsed.href
      } catch {
        setEditEmojiStickerError('请输入有效的 http 或 https 图片 URL')
        return
      }
    }
    const updatedSticker = { ...sticker, name, src: sourceUrl || sticker.src }
    setEmojiGroups((current) => current.map((group) => {
      let stickers = group.stickers.map((item) => item.id === sticker.id ? updatedSticker : item)
      if (group.id === selectedEmojiGroupId && group.id !== editEmojiStickerGroupId) stickers = stickers.filter((item) => item.id !== sticker.id)
      if (group.id === editEmojiStickerGroupId && !stickers.some((item) => item.id === sticker.id)) stickers = [...stickers, updatedSticker]
      return { ...group, stickers }
    }))
    setSelectedEmojiGroupId(editEmojiStickerGroupId)
    setEditingEmojiStickerId(null)
    setEditEmojiStickerError('')
  }

  const requestAIReply = async (sourceMessages: Message[] = messagesRef.current, proactive = false) => {
    if (typingRef.current) return
    typingRef.current = true
    setTyping(true)
    const guard = createReplyGuard(sourceMessages)
    activeReplyGuard.current = guard
    const controller = new AbortController()
    replyController.current = controller
    const timeout = window.setTimeout(() => controller.abort(), REPLY_REQUEST_MAX_AGE_MS)
    const hasStaleSource = () => controller.signal.aborted || guard.isStale(messagesRef.current)
    try {
      // IndexedDB keeps messages in send order; preserve it so legacy records
      // without a full timestamp are never re-dated to today for AI context.
      const conversationMessages = [...sourceMessages]
      if (!conversationMessages.some((message) => message.role === 'user')) {
        if (!proactive) window.alert('请先发送一条消息，再点击左侧按钮获取回复')
        return
      }
      const getLatestMeaningfulMessage = (items: Message[]) => [...items]
        .filter((message) => !message.error && normalizeMessageContent(message.content).trim())
        .at(-1)
      const sourceLatestMessage = getLatestMeaningfulMessage(conversationMessages)
      const recentRoleMessages = conversationMessages
        .filter((message) => message.role === 'assistant' && !message.error && normalizeMessageContent(message.content).trim())
        .slice(-12)
      const latestUserMessage = [...conversationMessages].reverse().find((message) => message.role === 'user' && !message.error && normalizeMessageContent(message.content).trim())
      const config = JSON.parse(localStorage.getItem(API_CONFIG_KEY) ?? 'null') as SavedApiConfig | null
      if (!config?.apiUrl?.trim() || !config.model?.trim()) throw new Error('请先在桌面「设置」中填写并保存 API 地址和模型名称')
      const embeddingConfig = JSON.parse(localStorage.getItem('mira-embedding-config') ?? '{}') as Pick<SavedApiConfig, 'embeddingApiUrl' | 'embeddingApiKey' | 'embeddingModel'>
      const base = config.apiUrl.trim().replace(/\/+$/, '')
      const endpoint = `${base.endsWith('/v1') ? base : `${base}/v1`}/chat/completions`
      const availableEmojiGroups = emojiLibraryLoaded ? emojiGroups : await loadEmojiGroups().catch(() => emojiGroups)
      const selectedRoleStickers = availableEmojiGroups.filter((group) => characterEmojiGroupIds.includes(group.id)).flatMap((group) => group.stickers)
      const minimum = proactive ? 1 : Math.max(1, Math.floor(Number.isFinite(characterReplyMinCount) ? characterReplyMinCount : 2))
      const maximum = proactive ? 1 : Math.max(minimum, Math.floor(Number.isFinite(characterReplyMaxCount) ? characterReplyMaxCount : 4))
      const rangeSize = maximum - minimum + 1
      let preferredReplyCount = minimum + Math.floor(Math.random() * rangeSize)
      if (rangeSize > 1 && preferredReplyCount === lastReplyTargetCount.current) preferredReplyCount = minimum + ((preferredReplyCount - minimum + 1) % rangeSize)
      lastReplyTargetCount.current = preferredReplyCount
      const activeWorldbookEntries = await loadTriggeredWorldbookEntries(characterWorldbookIds, conversationMessages)
      let vectorMemoryContext: string[] = []
      let recalledOriginalContext: string[] = []
      let recalledQuoteSourceMessages: Message[] = []
      let archivedIds = new Set<string>()
      if (vectorMemoryEnabled && conversationType === 'direct') {
        try {
          const { progress } = await getMemoryState(conversationId)
          archivedIds = new Set(progress.archivedMessageIds)
          if (embeddingConfig.embeddingApiUrl?.trim() && embeddingConfig.embeddingModel?.trim()) {
            const retrieved = await retrieveSummaries(conversationId, conversationMessages.slice(-4).map((message) => message.content).join('\n'), embeddingConfig, memoryRetrievalCount, memorySimilarityThreshold)
            vectorMemoryContext = retrieved.map((item) => `（历史对话摘要线索；相关度 ${item.score.toFixed(2)}；${item.startAt ? new Date(item.startAt).toLocaleDateString() : '时间未知'}；并非逐字原文）${item.content}`)
            const recallQuery = conversationMessages.slice(-3).map((message) => normalizeMessageContent(message.content)).join('\n')
            const asksAboutPast = /(以前|之前|上次|那天|当时|还记得|记不记得|曾经|过去|后来|具体细节|原话|哪一次|什么时候|答应过|说过)/i.test(recallQuery)
            if (asksAboutPast && retrieved.length) {
              const recalled = await loadSummarySourceMessages(conversationId, retrieved.slice(0, 2).map((item) => item.id), 8)
              recalledQuoteSourceMessages = recalled.map((message) => ({ ...message, role: message.role, time: message.time ?? '', content: normalizeMessageContent(message.content) }))
              recalledOriginalContext = recalled.map((message) => `${message.role === 'user' ? '用户' : characterName}${message.sentAt ? `（${formatMessageDateTime(new Date(message.sentAt))}）` : ''}：${normalizeMessageContent(message.content)}`)
            }
          }
        } catch (cause) { console.warn('向量记忆检索失败，将继续普通聊天', cause) }
      }
      const worldbookPositionLabels: Record<number, string> = { 1: '角色定义之后', 2: '示例消息之前', 3: '示例消息之后', 5: '作者注记顶部', 6: '作者注记底部' }
      const formatWorldbookEntries = (entries: ActiveWorldbookEntry[]) => entries.map((entry) => `【${entry.bookTitle}${entry.comment ? ` · ${entry.comment}` : ''}】\n${entry.content}`).join('\n\n')
      const worldbookSystemBlocks = Object.entries(worldbookPositionLabels).flatMap(([position, label]) => {
        const entries = activeWorldbookEntries.filter((entry) => entry.position === Number(position))
        return entries.length ? [`【世界书注入位置：${label}】\n${formatWorldbookEntries(entries)}`] : []
      })
      let userWeatherContext = ''
      if (userWeatherLocation) {
        const weatherController = new AbortController()
        const weatherTimeout = window.setTimeout(() => weatherController.abort(), 3500)
        try { userWeatherContext = formatWeatherContext(await fetchCurrentWeather(userWeatherLocation, weatherController.signal)) }
        catch { /* Weather is optional; never block the normal AI conversation. */ }
        finally { window.clearTimeout(weatherTimeout) }
      }
      const sharedStoryMemory = conversationType === 'direct' ? loadStoryMemoryForCharacter(conversationId) : []
      const activeAccount = getActiveAccount()
      const accountPersona = getAccountPersona(activeAccount.id).trim()
      const userNickname = localStorage.getItem('mira-profile-nickname')?.trim() || activeAccount.name || 'User'
      const userRealName = localStorage.getItem('mira-profile-real-name')?.trim() || ''
      const systemInstructions = [
        ...(vectorMemoryContext.length ? [`【历史聊天摘要（背景线索，不是逐字原文）】以下内容是旧聊天的语义摘要，可能压缩或改写，仅在与当前话题相关时辅助理解；不得当作用户此刻状态、最近发言或对角色问题的回答，也不得逐字引用。当前用户明确表达优先。\n${vectorMemoryContext.map((memory, index) => `${index + 1}. ${memory}`).join('\n')}`] : []),
        ...(recalledOriginalContext.length ? [`【按需回查的旧聊天原文（历史证据，不是当前发言）】以下文字来自可追溯的旧聊天记录。只在用户确实询问相关往事时参考；引用时保留原说话人及上下文，不得将旧内容说成用户最近才说，也不得据此推断用户当前状态或替用户回答角色之后提出的问题。\n${recalledOriginalContext.join('\n')}`] : []),
        ...(proactive ? [`这是一次角色主动联系，请围绕双方已有话题、关系与角色人设自然承接或开启话题；时间上下文仅用于判断旧话题是否仍适用，不是开场主题。不要重复近期已说过的内容或仅换措辞复述。只生成一条简短自然的消息。`, ...(recentRoleMessages.length ? [`【角色近期已说内容（包含仍保留在记录中的原文和翻译）】\n${recentRoleMessages.map((message, index) => `${index + 1}. 原文：${normalizeMessageContent(message.content)}${message.translation?.trim() ? `\n   翻译：${normalizeMessageContent(message.translation)}` : ''}`).join('\n')}`] : [])] : []),
        characterBilingualReplies
          ? `请结合角色姓名与人设判断角色所属语言/文化背景；若角色是外国人或人设明确使用外语，请用该角色自然的母语写回复，并为每条外语消息附上准确、自然的简体中文翻译。每条消息必须严格使用格式 [[bilingual]]外语原文[[translation]]中文翻译[[/bilingual]]，一条消息一组标签，消息之间换行；不要输出标签外的说明。若无标点但语义已转到另一件事、场景或反应，请在两组标签之间插入 [[message]] 标记作为消息边界；标记会被应用解析，不要解释。翻译不计作单独消息。每次回复拆分后的消息总数必须在 ${minimum}–${maximum} 条范围内并自然变化，参考条数 ${preferredReplyCount} 不是固定目标。请先在内部确认完整双语消息组数量在范围内再输出。如果角色并非外国人或人设未指定外语，则仍按角色人设最自然的语言回复，但每条仍需提供中文翻译。表情包应独立成条并计入总数；如使用表情包，按 [[bilingual]][[sticker:ID]][[translation]]中文情绪说明[[/bilingual]] 格式输出。`
          : `每次回复拆分后的消息总数必须在 ${minimum}–${maximum} 条范围内，并随内容自然变化，不要固定成同一条数。本轮随机参考条数为 ${preferredReplyCount}，但它不是硬性目标：若按自然语义分句后的条数已在范围内，必须保留自然分句，不要为了匹配参考条数而合并短句。每条独立消息必须单独占一行，换行是区分消息的首选方式；语义上已经转到另一件事、另一个场景或另一段反应时，即使没有标点也必须拆成新消息。为确保无标点的语义转折能被识别，请在这样的消息边界插入标记 [[message]]；不要把标记显示给用户，也不要在消息内容中解释标记。例如“敷衍得好明显泥”和“老板刚拿外套了，感觉快能溜了”要输出为“敷衍得好明显泥[[message]]老板刚拿外套了，感觉快能溜了”，应用会将标记解析为两条消息。句内需要停顿时再使用逗号等标点；不要只依赖逗号来表示消息边界，也不要把多个语义独立的内容连写在同一条消息中。请先按自然语义拆分并检查总数处于范围内；不要为了凑条数破坏自然断句，也不要输出检查过程。如果“。！？”用于单独表达情绪，请单独放在一行，它会作为独立气泡保留并计数。每个表情包标记单独算一条，不与文字同气泡，且计入总数。`,
        ...(characterBilingualReplies ? [] : [`断句补充要求：换话题、换场景、从评价转为报告新情况等语义转折，必须另起一行作为新消息，即使原句没有标点。示例：“敷衍得好明显泥”和“老板刚拿外套了，感觉快能溜了”是两条消息，不能合并成“敷衍得好明显泥老板刚拿外套了感觉快能溜了”。`]),
        ...activeWorldbookEntries.filter((entry) => entry.position === 0).map((entry) => `【世界书注入位置：角色定义之前 · ${entry.bookTitle}${entry.comment ? ` · ${entry.comment}` : ''}】\n${entry.content}`),
        ...(!characterPersona.trim() ? [] : [`你正在扮演角色“${characterName}”。角色真名是“${characterRealName}”，当前微信应用及线上聊天使用的网名是“${characterName}”。请遵循以下角色人设进行回应：\n${characterPersona}`]),
        [`【网名与真名】当前对话中，角色的网名是“${characterName}”，角色真名是“${characterRealName}”；用户网名是“${userNickname}”，用户真名是“${userRealName || '未提供'}”。网名是应用中的线上称呼，真名是现实身份资料。请区分两者，线上聊天默认使用网名；不要擅自把真名当网名、替换网名或公开任何一方的真名。`],
        ...(accountPersona ? [`【当前账号的人设 / 用户长期背景资料】\n${accountPersona}\n这是账号资料，不是聊天记录。它只用于在当前话题确实相关时辅助理解用户；不表示用户当前正在做这些事、不表示用户最近提过这些内容，也不能作为对你提问的回答。不要为展示记忆而复述、改写或评价其中的细节，不要把它包装成双方聊过的话。用户在当前聊天中的明确表达优先于此资料。`] : []),
        ...(userWeatherContext ? [userWeatherContext] : []),
        ...(sharedStoryMemory.length ? [`【剧情应用记忆（另一互动场景）】以下内容属于“剧情”应用中的另一段共同互动，可在剧情话题相关时帮助保持连续；它不是用户在当前微信聊天中的发言或对本聊天问题的回答，不要仅为展示记忆而复述。\n${sharedStoryMemory.map((message) => `${message.role === 'user' ? '用户在剧情中的发言' : '角色在剧情中的发言'}：${message.content}`).join('\n')}`] : []),
        ...worldbookSystemBlocks,
        ...(selectedRoleStickers.length ? [`可用表情包及标记：${selectedRoleStickers.map((sticker) => `${sticker.name?.trim() || '表情'}：[[sticker:${sticker.id}]]`).join('、')}。请在合适时直接输出对应的完整标记；不要使用未列出的标记，也不必每条回复都使用。`] : []),
      ]
      const safeEndpoint = (() => {
        try {
          const url = new URL(endpoint)
          url.username = ''
          url.password = ''
          url.search = ''
          url.hash = ''
          return url.toString()
        } catch { return endpoint.split('?')[0] }
      })()
      const callAI = async (requestMessages: ApiConsoleMessage[], action: string) => {
        if (action !== '生成长期记忆摘要' && hasStaleSource()) throw new Error('对话上下文已更新或请求已过期')
        const logId = startApiConsoleEntry({ model: config.model, endpoint: safeEndpoint, action, requestMessages })
        try {
          const response = await fetch(endpoint, {
            signal: action === '生成长期记忆摘要' ? undefined : controller.signal,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(config.apiKey?.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
            },
            body: JSON.stringify({ model: config.model, temperature: Number.isFinite(config.temperature) ? config.temperature : 0.7, messages: requestMessages }),
          })
          if (!response.ok) {
            const detail = await response.text()
            const error = `API 请求失败（${response.status}）${detail ? `：${detail.slice(0, 240)}` : ''}`
            finishApiConsoleEntry(logId, { status: 'error', error, httpStatus: response.status })
            throw new Error(error)
          }
          const data = await response.json() as {
            choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>
            usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; input_tokens?: number; output_tokens?: number }
          }
          const content = data.choices?.[0]?.message?.content
          const result = typeof content === 'string' ? content : content?.map((part) => part.text ?? '').join('') ?? ''
          const tokenUsage = data.usage ? {
            promptTokens: data.usage.prompt_tokens ?? data.usage.input_tokens,
            completionTokens: data.usage.completion_tokens ?? data.usage.output_tokens,
            totalTokens: data.usage.total_tokens,
          } : undefined
          if (!result) {
            finishApiConsoleEntry(logId, { status: 'error', error: 'API 返回内容为空', tokenUsage })
            throw new Error('API 返回内容为空')
          }
          finishApiConsoleEntry(logId, { status: 'success', response: result, tokenUsage })
          return result
        } catch (error) {
          if (error instanceof TypeError || !(error instanceof Error && (error.message.startsWith('API 请求失败') || error.message === 'API 返回内容为空'))) {
            finishApiConsoleEntry(logId, { status: 'error', error: error instanceof Error ? error.message : '网络请求失败' })
          }
          throw error
        }
      }
      const memoryState = vectorMemoryEnabled && conversationType === 'direct' ? await getMemoryState(conversationId).catch(() => null) : null
      archivedIds = new Set(memoryState?.progress.archivedMessageIds ?? archivedIds)
      if (vectorMemoryEnabled && conversationType === 'direct' && autoArchiveEnabled) {
        const archivable = conversationMessages.filter((message) => !archivedIds.has(message.id))
        if (countArchivableMessages(archivable) >= Math.max(2, archiveIntervalMessages)) {
          void archiveConversation(conversationId, conversationMessages, Math.max(2, archiveIntervalMessages), async (prompt) => callAI(prompt, '生成长期记忆摘要'), embeddingConfig).then((result) => { if (result.archived) window.dispatchEvent(new Event('mira-memory-updated')) }).catch((cause) => console.warn('长期记忆自动整理失败，原始聊天仍保留，可稍后重试', cause))
        }
      }
      const recentWindow = vectorMemoryEnabled && conversationType === 'direct' ? Math.max(4, recentMessagesToSend) : conversationMessages.length
      const historySourceMessages = conversationMessages.filter((message) => !archivedIds.has(message.id) || !vectorMemoryEnabled).slice(-recentWindow)
      const quoteTargets = validReplyQuoteTargets(
        [...historySourceMessages, ...recalledQuoteSourceMessages],
        localStorage.getItem('mira-profile-nickname')?.trim() || getActiveAccount().name || 'User',
      )
      const quoteTargetInstructions = quoteTargets.size
        ? `【可创建引用卡片的用户消息】以下每条均为本聊天中的真实用户消息。若某一条回复明确回应其中一条，必须在该回复段落前输出 [[reply-to:对应ID]]；同一条连续内容可共用一个标记，不同段落可选不同 ID。无关的新话题不加标记。只能使用清单里的 ID。\n${[...quoteTargets.values()].map((target) => `ID=${target.messageId}；说话人=用户；原文=${serializeMessageForAI(target.content)}`).join('\n')}`
        : '【可创建引用卡片的用户消息】当前上下文没有可验证的用户消息 ID，不要生成引用标记。'
      const historyRequestMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = historySourceMessages.map((message) => {
        const timestamp = getReliableMessageDate(message)
        const timeContext = timestamp ? `【发送时间：${formatMessageDateTime(timestamp)}】\n` : '【发送时间：未知；这是旧记录，无法可靠判断日期和间隔】\n'
        const quoteContext = message.quote ? `引用消息：${message.quote.name}：${serializeMessageForAI(message.quote.content)}\n` : ''
        return { role: message.role, content: `${timeContext}${quoteContext}${serializeMessageForAI(message.content)}` }
      })
      const depthEntries = activeWorldbookEntries.filter((entry) => entry.position === 4)
      const depthInsertions = new Map<number, ActiveWorldbookEntry[]>()
      for (const entry of depthEntries) {
        const index = Math.max(0, Math.min(historyRequestMessages.length, historyRequestMessages.length - entry.depth))
        depthInsertions.set(index, [...(depthInsertions.get(index) ?? []), entry])
      }
      const positionedHistory: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = []
      for (let index = 0; index <= historyRequestMessages.length; index++) {
        const entries = depthInsertions.get(index)
        if (entries?.length) positionedHistory.push({ role: 'system', content: `【世界书注入位置：@ Depth ${historyRequestMessages.length - index}】\n${formatWorldbookEntries(entries)}` })
        if (index < historyRequestMessages.length) positionedHistory.push(historyRequestMessages[index])
      }
      const baseRequestMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
        ...(systemInstructions.length ? [{ role: 'system' as const, content: systemInstructions.join('\n\n') }] : []),
        { role: 'system', content: quoteTargetInstructions },
        ...positionedHistory,
      ]
      if (hasStaleSource()) return
      let segments: ReplySegment[] = []
      let lastAttemptError: unknown
      let proactiveDuplicateRetryCount = 0
      let duplicateOutputExhausted = false
      // Retry three times after the first attempt. Validate the reply before
      // accepting it, so malformed output is retried without partial messages.
      for (let attempt = 0; attempt <= 3; attempt++) {
        if (hasStaleSource()) return
        try {
          const retryReminders = [
            characterBilingualReplies && attempt > 0
              ? `格式纠正（第 ${attempt} 次重试）：上一条输出未包含完整原文和中文翻译。请重新完整生成本轮回复，严格对每条消息使用 [[bilingual]]原文[[translation]]简体中文翻译[[/bilingual]]；原文和翻译都必须非空，不要省略翻译，不要输出标签外说明。`
              : '',
            proactive && proactiveDuplicateRetryCount > 0
              ? `重复内容纠正：上一条候选回复与角色近期已经说过的意思重复了。这次不要重述或只换词。请改为简短自然地询问用户近况/是否在忙，或开启一个与近期已说内容明显不同的新话题；如果不能自然做到，就给出一句简短关心。`
              : '',
          ].filter(Boolean)
          const requestForAttempt: ApiConsoleMessage[] = retryReminders.length
            ? [...baseRequestMessages, { role: 'system', content: retryReminders.join('\n\n') }]
            : [...baseRequestMessages]
          requestForAttempt.push({ role: 'system', content: buildReplyTimeContext(conversationMessages, new Date(), undefined, proactive) })
          requestForAttempt.push({ role: 'system', content: TYPO_COMMUNICATION_GUIDANCE })
          requestForAttempt.push({ role: 'system', content: CONVERSATION_EVIDENCE_GUIDANCE })
          requestForAttempt.push({ role: 'system', content: buildConversationEvidenceContext(conversationMessages) })
          requestForAttempt.push({ role: 'system', content: MESSAGE_REFERENCE_GUIDANCE })
          const reply = await callAI(requestForAttempt, proactive ? '角色主动消息' : '首次回复')
          if (hasStaleSource()) return
          if (!reply) throw new Error('API 返回内容为空')
          const parsedWithReferences: ReplySegment[] = characterBilingualReplies
            ? parseBilingualReply(reply, quoteTargets)
            : parsePlainReplyWithReferences(reply, quoteTargets)
          const parsed = deduplicateReplyQuotes(parsedWithReferences)
          if (!parsed.length) throw new Error('AI 回复格式无法识别，请调整角色双语回复设置或重试')
          if (proactive && recentRoleMessages.length && parsed.some((segment) => recentRoleMessages.some((previous) =>
            messageIsNearDuplicate(segment.content, previous.content)
            || Boolean(segment.translation && previous.translation && messageIsNearDuplicate(segment.translation, previous.translation))
            || Boolean(segment.translation && messageIsNearDuplicate(segment.translation, previous.content))
            || Boolean(previous.translation && messageIsNearDuplicate(segment.content, previous.translation))
          ))) {
            if (proactiveDuplicateRetryCount < 1) {
              proactiveDuplicateRetryCount++
              continue
            }
            duplicateOutputExhausted = true
            break
          }
          segments = parsed
          lastAttemptError = undefined
          break
        } catch (error) {
          if (hasStaleSource()) return
          lastAttemptError = error
          if (attempt >= 3) break
          await new Promise((resolve) => window.setTimeout(resolve, 700 * (attempt + 1)))
        }
      }
      if (!segments.length) {
        if (proactive && sourceLatestMessage?.id) proactiveExhaustedSourceId.current = sourceLatestMessage.id
        if (duplicateOutputExhausted) return
        throw lastAttemptError instanceof Error ? lastAttemptError : new Error('AI 请求失败，已重试 3 次，请检查 API 配置后重试')
      }
      if (proactive) proactiveExhaustedSourceId.current = null
      if (hasStaleSource()) return
      for (const [index, segment] of segments.entries()) {
        if (index) await new Promise((resolve) => window.setTimeout(resolve, 300))
        if (hasStaleSource()) return
        const responseTime = new Date()
        const replyId = createMessageId()
        guard.acceptOwnMessage(replyId)
        setMessages((current) => [...current, { id: replyId, role: 'assistant', content: segment.content, translation: segment.translation, time: `${String(responseTime.getHours()).padStart(2, '0')}:${String(responseTime.getMinutes()).padStart(2, '0')}`, sentAt: responseTime.toISOString(), segmented: true, ...(segment.quote ? { quote: segment.quote } : {}), ...(proactive && latestUserMessage ? { proactiveForUserMessageId: latestUserMessage.id } : {}) }])
      }
      const latestSegment = segments[segments.length - 1]
      let nativeNotificationHandled = false
      if (latestSegment) {
        const latestMessage = normalizeMessageContent(latestSegment.translation || latestSegment.content).replace(/\[\[sticker:[^\]]+\]\]/g, '[表情包]')
        nativeNotificationHandled = await notifyChatReply(storageId, characterName, latestMessage)
      }
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([140, 60, 140])
      } catch { /* Vibration is optional and must not interrupt an AI reply. */ }
      if (!nativeNotificationHandled) {
        void playActiveNotificationSound()
      }
    } catch (error) {
      if (hasStaleSource()) return
      const message = error instanceof Error ? error.message : '请求失败，请检查 API 配置和网络连接'
      const responseTime = new Date()
      setMessages((current) => [...current, { id: createMessageId(), role: 'assistant', content: message, time: `${String(responseTime.getHours()).padStart(2, '0')}:${String(responseTime.getMinutes()).padStart(2, '0')}`, sentAt: responseTime.toISOString(), segmented: true, error: true }])
      void playActiveErrorNotificationSound()
    } finally {
      window.clearTimeout(timeout)
      if (replyController.current === controller) replyController.current = null
      if (activeReplyGuard.current === guard) activeReplyGuard.current = null
      typingRef.current = false
      setTyping(false)
    }
  }

  useEffect(() => { requestAIReplyRef.current = requestAIReply })

  useEffect(() => {
    if (!isActive || document.visibilityState !== 'visible' || conversationType !== 'direct' || !proactiveMessagesEnabled || loadedStorageId !== storageId) {
      proactiveWasInactive.current = true
      return
    }
    const latestMessage = [...messages].reverse().find((message) => !message.error && normalizeMessageContent(message.content).trim())
    const latestUserMessage = [...messages].reverse().find((message) => message.role === 'user' && !message.error && normalizeMessageContent(message.content).trim())
    // Old records without sentAt cannot safely be treated as if they were sent today.
    if (!latestMessage || !latestUserMessage) { proactiveWasInactive.current = false; return }
    if (messages.some((message) => message.proactiveForUserMessageId === latestUserMessage.id)) { proactiveWasInactive.current = false; return }
    const resumed = proactiveWasInactive.current || proactiveScheduleRef.current?.storageId !== storageId || proactiveScheduleRef.current?.resumeToken !== proactiveResumeToken
    const sourceChanged = proactiveScheduleRef.current?.sourceMessageId !== latestMessage.id
    // A previous attempt may have failed (for example, while the API was
    // unavailable). Allow a fresh attempt when the user returns to this chat;
    // successful proactive replies are guarded by proactiveForUserMessageId.
    if (resumed) {
      proactiveAttemptedUserMessageIds.current.delete(latestUserMessage.id)
      if (proactiveExhaustedSourceId.current === latestMessage.id) proactiveExhaustedSourceId.current = null
    }
    if (proactiveAttemptedUserMessageIds.current.has(latestUserMessage.id)) { proactiveWasInactive.current = false; return }
    if (proactiveExhaustedSourceId.current === latestMessage.id) return
    // When the chat becomes active again, preserve the last message's reliable
    // timestamp. Resetting to Date.now() here made an overdue conversation wait
    // through the full interval again after the app was backgrounded/reopened.
    // Legacy messages without sentAt still start a fresh foreground timer.
    const reliableLatestMessageAt = getReliableMessageDate(latestMessage)?.getTime()
    const idleSince = resumed || sourceChanged
      ? (reliableLatestMessageAt ?? Date.now())
      : proactiveScheduleRef.current?.anchor ?? reliableLatestMessageAt ?? Date.now()
    proactiveScheduleRef.current = { storageId, sourceMessageId: latestMessage.id, anchor: idleSince, resumeToken: proactiveResumeToken }
    proactiveWasInactive.current = false
    const minMinutes = Number.isFinite(proactiveMinWaitMinutes) ? Math.max(1, Math.floor(proactiveMinWaitMinutes)) : 10
    const maxMinutes = Number.isFinite(proactiveMaxWaitMinutes) ? Math.max(minMinutes + 1, Math.floor(proactiveMaxWaitMinutes)) : Math.max(60, minMinutes + 1)
    const minWaitMs = minMinutes * 60_000
    const maxWaitMs = maxMinutes * 60_000
    let timer: number | null = null
    let finished = false
    const scheduleCheck = (delay: number) => { timer = window.setTimeout(check, Math.max(0, delay)) }
    const trigger = () => {
      if (finished) return
      if (!isActive || document.visibilityState !== 'visible') { proactiveWasInactive.current = true; scheduleCheck(15_000); return }
      if (typingRef.current) { scheduleCheck(15_000); return }
      const currentLatestMessage = [...messagesRef.current]
        .filter((message) => !message.error && normalizeMessageContent(message.content).trim())
        .at(-1)
      if (currentLatestMessage?.id !== latestMessage.id) { finished = true; return }
      finished = true
      proactiveAttemptedUserMessageIds.current.add(latestUserMessage.id)
      void requestAIReplyRef.current?.(messagesRef.current, true)
    }
    const check = () => {
      if (finished) return
      if (!isActive || document.visibilityState !== 'visible') { proactiveWasInactive.current = true; scheduleCheck(15_000); return }
      const elapsed = Date.now() - idleSince
      if (elapsed >= maxWaitMs) { trigger(); return }
      if (elapsed < minWaitMs) { scheduleCheck(minWaitMs - elapsed); return }
      if (typingRef.current) { scheduleCheck(Math.min(15_000, maxWaitMs - elapsed)); return }
      const progress = Math.max(0, Math.min(1, (elapsed - minWaitMs) / Math.max(1, maxWaitMs - minWaitMs)))
      const triggerChance = 0.06 + progress * 0.74
      if (Math.random() < triggerChance) { trigger(); return }
      scheduleCheck(Math.min(60_000, maxWaitMs - elapsed))
    }
    const initialDelay = Math.max(0, idleSince + minWaitMs - Date.now())
    scheduleCheck(initialDelay)
    return () => { finished = true; if (timer !== null) window.clearTimeout(timer) }
  }, [conversationType, isActive, loadedStorageId, messages, proactiveMessagesEnabled, proactiveMaxWaitMinutes, proactiveMinWaitMinutes, proactiveResumeToken, storageId])

  const regenerateLatestAIReply = (messageId: string) => {
    if (typing || !latestAssistantTurnIds.has(messageId)) return
    const chronological = [...messages]
    let start = chronological.length
    while (start > 0 && chronological[start - 1].role === 'assistant') start -= 1
    const removedIds = new Set(chronological.slice(start).map((message) => message.id))
    const history = chronological.slice(0, start)
    setMessages((current) => current.filter((message) => !removedIds.has(message.id)))
    setExpandedTranslations((current) => current.filter((id) => !removedIds.has(id)))
    setActiveMessageMenu(null)
    void requestAIReply(history)
  }

  const settleComposerFeatureScroll = () => {
    if (composerFeatureSettleTimer.current !== null) window.clearTimeout(composerFeatureSettleTimer.current)
    composerFeatureSettleTimer.current = null
    const track = composerFeatureTrack.current
    if (!track || !track.clientWidth) return
    const page = getComposerFeaturePage(track.scrollLeft, track.clientWidth)
    setComposerFeaturePage(page)
    const target = page * track.clientWidth
    if (Math.abs(track.scrollLeft - target) > 1) track.scrollTo({ left: target, behavior: "smooth" })
  }

  return <main className="app-shell"><div ref={chatPhone} className="phone chat-phone" onClick={(event) => { const target = event.target as HTMLElement; if (target.closest('.emoji-panel') || target.closest('.emoji-panel-toggle') || target.closest('.composer-feature-panel') || target.closest('.composer-feature-toggle')) return; if (!target.closest('.message-action-menu')) setActiveMessageMenu(null); setEmojiPanelOpen(false); setComposerFeaturePanelOpen(false); setActiveStickerMenuId(null) }}>
    <header className="chat-header"><button className="chat-back-button" onClick={onBack} aria-label="返回消息列表"><img src={returnIcon} alt=""/></button><strong className="chat-title">{conversationType === 'group' ? formatGroupTitle(characterName, groupMemberCount) : displayName}</strong><button className="icon-button" aria-label={conversationType === 'group' ? '群聊设置' : '编辑角色'} onClick={conversationType === 'group' ? onOpenGroupSettings : onEditCharacter}>{conversationType === 'group' ? <MoreHorizontal size={24}/> : <img className="chat-profile-icon" src={profileIcon} alt=""/>}</button></header>
    <section ref={messageList} className="messages">{visible.map((message, index) => {
      const previous = index > 0 ? visible[index - 1] : null
      const crossesDay = previous ? !sameCalendarDay(message.parsedDate, previous.parsedDate) : true
      const elapsed = previous ? message.parsedDate.getTime() - previous.parsedDate.getTime() : Infinity
      const showTimestamp = !previous || crossesDay || elapsed >= 5 * 60 * 1000
      return <div className="message-group" key={message.id}>{showTimestamp && <div className="message-timestamp"><span>{formatTimeLabel(message.parsedDate, new Date())}</span></div>}<div data-message-id={message.id} className={'message-row ' + message.role + (highlightedMessageId === message.id ? ' quote-target-highlight' : '')} onPointerDown={(event) => beginMessageLongPress(event, message.id)} onPointerMove={moveMessageLongPress} onPointerUp={clearLongPress} onPointerCancel={clearLongPress} onContextMenu={(event) => { event.preventDefault(); clearLongPress(); setActiveMessageMenu(message.id) }} onClickCapture={(event) => { if (activeMessageMenu === message.id && (event.target as HTMLElement).closest('.user-message-avatar')) event.stopPropagation() }}>{multiSelect && <button type="button" className={'message-select-control' + (selectedMessageIds.includes(message.id) ? ' selected' : '')} aria-label={selectedMessageIds.includes(message.id) ? '取消选择消息' : '选择消息'} onClick={(event) => { event.stopPropagation(); toggleMessageSelection(message.id) }}>{selectedMessageIds.includes(message.id) ? '✓' : ''}</button>}{message.role === 'assistant' ? <div className="message-avatar">{characterPhoto ? <img className="role-chat-avatar" src={characterPhoto} alt=""/> : <Bot size={15}/>}</div> : <UserAvatar className="message-avatar user-message-avatar"/>}<div className="message-body"><div className={isApiErrorMessage(message) ? 'bubble api-error-bubble' : /^(?:\s*\[\[sticker:[^\]]+\]\]\s*)+$/.test(message.content) ? 'bubble sticker-only-bubble' : 'bubble' + (message.translation ? ' translatable-bubble' : '')} aria-expanded={message.translation ? expandedTranslations.includes(message.id) : undefined} onClick={() => { if (!message.translation || multiSelect) return; setExpandedTranslations((current) => current.includes(message.id) ? current.filter((id) => id !== message.id) : [...current, message.id]) }}>{message.content.split(/(\[\[sticker:[^\]]+\]\])/g).map((part, partIndex) => { const match = part.match(/^\[\[sticker:([^\]]+)\]\]$/); const src = match ? emojiStickerSources.get(match[1]) : undefined; return src ? <img key={`${message.id}-${partIndex}`} className="chat-message-sticker" src={src} alt="表情"/> : renderMessageText(match ? '[表情]' : part, `${message.id}-${partIndex}`) })}</div>{message.translation && expandedTranslations.includes(message.id) && <div className="message-translation"><div>{renderMessageText(message.translation, `${message.id}-translation`)}</div><small><span className="message-translation-check" aria-hidden="true"><Check size={10} strokeWidth={3}/></span>由微信提供翻译支持</small></div>}{message.quote && <button type="button" className="message-quote-card" onClick={(event) => { event.stopPropagation(); const target = messages.find((candidate) => candidate.id === message.quote?.messageId); if (target?.translation) setExpandedTranslations((current) => current.includes(target.id) ? current : [...current, target.id]); if (message.quote?.messageId) jumpToQuotedMessage(message.quote.messageId) }} aria-label={`跳转到${displayedQuoteSenderName(message.quote)}的引用消息`}><strong>{displayedQuoteSenderName(message.quote)}：</strong><span>{normalizeMessageContent(message.quote.content).replace(/\[\[sticker:[^\]]+\]\]/g, '[表情包]')}</span></button>}</div>{activeMessageMenu === message.id && !multiSelect && <div className={'message-action-menu ' + message.role} onPointerDown={(event) => event.stopPropagation()}>{message.role === 'assistant' && <button type="button" disabled={typing || !latestAssistantTurnIds.has(message.id)} onClick={() => regenerateLatestAIReply(message.id)}>重新回复</button>}<button type="button" onClick={() => beginMessageQuote(message.id)}>引用</button><button type="button" onClick={() => beginMessageEdit(message.id)}>编辑</button><button type="button" onClick={() => deleteMessage(message.id)}>删除</button><button type="button" onClick={() => { setMultiSelect(true); setSelectedMessageIds([]); setActiveMessageMenu(null) }}>多选</button></div>}</div></div>
    })}{typing && <div className="message-row assistant typing-row"><div className="message-avatar">{characterPhoto ? <img className="role-chat-avatar" src={characterPhoto} alt=""/> : <Bot size={15}/>}</div><div className="bubble typing" style={{height:38,minHeight:38,maxHeight:38,flex:'0 0 auto',boxSizing:'border-box',padding:'9px 15px',alignItems:'center',lineHeight:'20px'}}><span/><span/><span/></div></div>}</section>{multiSelect && <div className="bulk-delete-bar"><span>已选择 {selectedMessageIds.length} 条</span><button type="button" onClick={deleteSelectedMessages} disabled={!selectedMessageIds.length}>删除</button><button type="button" onClick={() => { setMultiSelect(false); setSelectedMessageIds([]) }}>取消</button></div>}
    {emojiPanelOpen && <section className="emoji-panel" onClick={(event) => { event.stopPropagation(); if (emojiGroupMenuOpen && !(event.target as HTMLElement).closest('.emoji-group-actions')) setEmojiGroupMenuOpen(false) }}>
      <div className="emoji-panel-header"><div className="emoji-group-tabs">{emojiGroups.map((group) => <button type="button" key={group.id} className={group.id === selectedEmojiGroupId ? 'active' : ''} onClick={() => { setSelectedEmojiGroupId(group.id); setActiveStickerMenuId(null); finishStickerSelection() }}>{group.name}</button>)}</div><button type="button" className="emoji-batch-toggle" onClick={() => { if (stickerSelectionMode) finishStickerSelection(); else { setStickerSelectionMode(true); setSelectedStickerIds([]); setActiveStickerMenuId(null) } }}>{stickerSelectionMode ? '退出多选' : '多选'}</button><button type="button" className="emoji-group-add" aria-label="表情分组操作" aria-expanded={emojiGroupMenuOpen} onClick={(event) => { event.stopPropagation(); setEmojiGroupMenuOpen((open) => !open) }}>＋</button>{emojiGroupMenuOpen && <div className="emoji-group-actions" onClick={(event) => event.stopPropagation()}><button type="button" onClick={() => { setEmojiGroupMenuOpen(false); openBatchEmojiImporter() }}>批量导入</button><button type="button" onClick={() => { setEmojiGroupMenuOpen(false); createEmojiGroup() }}>添加分组</button><button type="button" onClick={() => { setEmojiGroupMenuOpen(false); openEmojiImporter() }}>导入表情</button><button type="button" disabled={!selectedEmojiGroup} onClick={() => { setEmojiGroupMenuOpen(false); renameEmojiGroup() }}>重命名</button><button type="button" disabled={emojiGroups.length <= 1} onClick={() => { setEmojiGroupMenuOpen(false); deleteEmojiGroup() }}>删除分组</button></div>}</div>
      {stickerSelectionMode && <div className="emoji-selection-toolbar"><span>已选 {selectedStickerIds.length} 个</span><select aria-label="移动到分组" value="" disabled={!selectedStickerIds.length || !emojiGroups.some((group) => group.id !== selectedEmojiGroupId)} onChange={(event) => { if (event.target.value) moveSelectedStickers(event.target.value) }}><option value="">移动到分组</option>{emojiGroups.filter((group) => group.id !== selectedEmojiGroupId).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><button type="button" className="delete-emoji-sticker" disabled={!selectedStickerIds.length} onClick={deleteSelectedStickers}>删除</button><button type="button" onClick={finishStickerSelection}>完成</button></div>}
      <div className="emoji-sticker-grid">{!selectedEmojiGroup?.stickers.length && <div className="emoji-sticker-empty">此分组还没有表情，点击「导入表情」添加</div>}{selectedEmojiGroup?.stickers.map((sticker) => <button type="button" className={'emoji-sticker-tile' + (selectedStickerIds.includes(sticker.id) ? ' selected' : '')} key={sticker.id} title={sticker.name ?? '表情'} onPointerDown={() => { if (stickerSelectionMode) return; emojiLongPressFired.current = false; emojiLongPressTimer.current = window.setTimeout(() => { emojiLongPressFired.current = true; setActiveStickerMenuId(sticker.id) }, 500) }} onPointerMove={() => { if (emojiLongPressTimer.current !== null) window.clearTimeout(emojiLongPressTimer.current); emojiLongPressTimer.current = null }} onPointerUp={() => { if (emojiLongPressTimer.current !== null) window.clearTimeout(emojiLongPressTimer.current); emojiLongPressTimer.current = null }} onPointerCancel={() => { if (emojiLongPressTimer.current !== null) window.clearTimeout(emojiLongPressTimer.current); emojiLongPressTimer.current = null }} onContextMenu={(event) => { event.preventDefault(); if (!stickerSelectionMode) { emojiLongPressFired.current = true; setActiveStickerMenuId(sticker.id) } }} onClick={() => { if (emojiLongPressFired.current) { emojiLongPressFired.current = false; return } if (stickerSelectionMode) toggleStickerSelection(sticker.id); else sendStickerMessage(sticker) }}><img src={sticker.src} alt={sticker.name ?? '表情'}/>{stickerSelectionMode && <span className="emoji-sticker-check">{selectedStickerIds.includes(sticker.id) ? '✓' : ''}</span>}<span className="emoji-sticker-name">{sticker.name ?? '表情'}</span></button>)}</div>
      {activeStickerMenuId && !stickerSelectionMode && selectedEmojiGroup?.stickers.find((sticker) => sticker.id === activeStickerMenuId) && <div className="emoji-sticker-menu"><span>表情操作</span><button type="button" onClick={selectCurrentEmojiGroup}>全选本组</button><button type="button" onClick={() => beginStickerEdit(selectedEmojiGroup.stickers.find((sticker) => sticker.id === activeStickerMenuId)!)}>编辑</button><button type="button" onClick={() => toggleStickerFavorite(selectedEmojiGroup.stickers.find((sticker) => sticker.id === activeStickerMenuId)!)}>收藏</button>{emojiGroups.filter((group) => group.id !== selectedEmojiGroupId).map((group) => <button type="button" key={group.id} onClick={() => moveStickerToGroup(selectedEmojiGroup.stickers.find((sticker) => sticker.id === activeStickerMenuId)!, group.id)}>移至{group.name}</button>)}<button type="button" className="delete-emoji-sticker" onClick={() => deleteSticker(activeStickerMenuId)}>删除表情</button><button type="button" onClick={() => setActiveStickerMenuId(null)}>关闭</button></div>}
    </section>}
    {composerFeaturePanelOpen && <section className="composer-feature-panel" onClick={(event) => event.stopPropagation()}><div ref={composerFeatureTrack} className="composer-feature-track" onScroll={(event) => { setComposerFeaturePage(getComposerFeaturePage(event.currentTarget.scrollLeft, event.currentTarget.clientWidth)); if (composerFeatureSettleTimer.current !== null) window.clearTimeout(composerFeatureSettleTimer.current); composerFeatureSettleTimer.current = window.setTimeout(settleComposerFeatureScroll, 180) }} onScrollEnd={settleComposerFeatureScroll}>{composerFeaturePages.map((page, pageIndex) => <div className="composer-feature-grid" key={pageIndex}>{page.map(({ label, Icon, iconSrc }) => <button type="button" className="composer-feature-item" key={label} onClick={() => { if (label === '相册' || label === '拍摄' || label === '视频通话' || label === '文件') setComposerFeaturePanelOpen(false) }}><span className="composer-feature-icon">{iconSrc ? <img className="composer-feature-art-icon" src={iconSrc} alt=""/> : Icon ? <Icon size={30} strokeWidth={2.5} fill={label === '位置' || label === '红包' || label === '转账' ? 'currentColor' : 'none'}/> : null}</span><span>{label}</span></button>)}</div>)}</div><div className="composer-feature-dots" aria-label="功能面板分页">{composerFeaturePages.map((_, index) => <button type="button" key={index} className={composerFeaturePage === index ? 'active' : ''} aria-label={`第 ${index + 1} 页`} onClick={() => composerFeatureTrack.current?.scrollTo({ left: index * (composerFeatureTrack.current.clientWidth), behavior: "smooth" })}/>)}</div></section>}    <div className={'composer' + (replyTarget ? ' has-reply-target' : '')}><button type="button" className="round-button" aria-label="请求AI回复" onClick={() => { void requestAIReply() }} disabled={typing}><img className="composer-reply-icon" src={replyIcon} alt=""/></button><input ref={composerInput} type="text" enterKeyHint="send" value={draft.replace(/\[\[sticker:[^\]]+\]\]/g, '[表情]')} onChange={(event) => setDraft(encodeComposerText(event.target.value))} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); sendLocalMessage(encodeComposerText(composerInput.current?.value ?? draft)) } }}/><button type="button" className="round-button emoji-panel-toggle" aria-label={emojiPanelOpen ? '收起表情面板' : '表情'} aria-expanded={emojiPanelOpen} onClick={(event) => { event.stopPropagation(); setEmojiPanelOpen((open) => !open); setComposerFeaturePanelOpen(false); setActiveStickerMenuId(null) }}><img className="composer-reply-icon" src={emojiPanelOpen ? emojiPanelCloseIcon : emojiIcon} alt=""/></button><button type="button" className={'send-button' + (draft.trim() ? ' has-message' : '')} aria-label={draft.trim() ? '发送消息' : composerFeaturePanelOpen ? '收起功能面板' : '打开功能面板'} aria-expanded={!draft.trim() && composerFeaturePanelOpen} onTouchEnd={(event) => { event.stopPropagation(); handleComposerAddTouch() }} onClick={(event) => { event.stopPropagation(); handleComposerAddClick() }}>{draft.trim() ? <><Send className="send-plane-icon" size={18}/><span className="send-text-label">发送</span></> : <img className="composer-reply-icon" src={composerFeaturePanelOpen ? emojiPanelCloseIcon : addIcon} alt=""/>}</button>{replyTarget && <div className="reply-target-preview"><span><strong>{quoteSenderName(replyTarget)}：</strong>{normalizeMessageContent(replyTarget.content).replace(/\[\[sticker:[^\]]+\]\]/g, '[表情包]')}</span><button type="button" aria-label="取消引用" onClick={() => setReplyTarget(null)}><X size={16}/></button></div>}</div>
    {editingEmojiStickerId && <div className="emoji-import-scrim" onClick={(event) => { event.stopPropagation(); setEditingEmojiStickerId(null) }}><section className="emoji-import-dialog" role="dialog" aria-modal="true" aria-label="编辑表情" onClick={(event) => event.stopPropagation()}><header><strong>编辑表情</strong><button type="button" aria-label="关闭" onClick={() => setEditingEmojiStickerId(null)}>×</button></header><label>表情名称<input value={editEmojiStickerName} onChange={(event) => setEditEmojiStickerName(event.target.value)} placeholder="请输入表情名称"/></label><label>所属分组<select value={editEmojiStickerGroupId} onChange={(event) => setEditEmojiStickerGroupId(event.target.value)}>{emojiGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label><label>图片 URL（留空保留当前图片）<input value={editEmojiStickerUrl} onChange={(event) => setEditEmojiStickerUrl(event.target.value)} placeholder="https://example.com/emoji.png" inputMode="url"/></label>{editEmojiStickerError && <p className="emoji-import-error" role="alert">{editEmojiStickerError}</p>}<footer><button type="button" onClick={() => { setEditingEmojiStickerId(null); setEditEmojiStickerError('') }}>取消</button><button type="button" className="emoji-import-confirm" onClick={saveStickerEdit}>确定</button></footer></section></div>}
    {batchEmojiImportOpen && <div className="emoji-import-scrim" onClick={() => setBatchEmojiImportOpen(false)}><section className="emoji-import-dialog emoji-batch-import-dialog" role="dialog" aria-modal="true" aria-label="批量导入表情" onClick={(event) => event.stopPropagation()}><header><strong>批量导入表情</strong><button type="button" aria-label="关闭" onClick={() => setBatchEmojiImportOpen(false)}>×</button></header><label>表情内容<textarea className="emoji-batch-import-text" value={batchEmojiImportText} onChange={(event) => setBatchEmojiImportText(event.target.value)} placeholder={'每行一条，例如：\n开心：https://example.com/happy.png\n难过：https://example.com/sad.png'} rows={7}/></label><input ref={batchEmojiFileInput} className="emoji-import-file-input" type="file" accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => { void readBatchEmojiFile(event.target.files?.[0]); event.currentTarget.value = '' }}/><button type="button" className="emoji-import-choose-file" onClick={() => batchEmojiFileInput.current?.click()}>上传 DOCX/TXT 文件</button><label>保存分组<select value={batchEmojiImportGroupId} onChange={(event) => setBatchEmojiImportGroupId(event.target.value)}>{emojiGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}<option value="__new__">＋ 新建分组</option></select></label>{batchEmojiImportGroupId === '__new__' && <label>新分组名称<input value={batchEmojiImportGroupName} onChange={(event) => setBatchEmojiImportGroupName(event.target.value)} placeholder="请输入分组名称"/></label>}{batchEmojiImportError && <p className="emoji-import-error" role="alert">{batchEmojiImportError}</p>}<footer><button type="button" onClick={() => setBatchEmojiImportOpen(false)}>取消</button><button type="button" className="emoji-import-confirm" onClick={() => { void importBatchEmojiContent() }}>导入</button></footer></section></div>}    {emojiImportOpen && <div className="emoji-import-scrim" onClick={(event) => { event.stopPropagation(); setEmojiImportOpen(false) }}><section className="emoji-import-dialog" role="dialog" aria-modal="true" aria-label="导入表情" onClick={(event) => event.stopPropagation()}><header><strong>导入表情</strong><button type="button" aria-label="关闭" onClick={() => setEmojiImportOpen(false)}>×</button></header><label>表情名称<input value={emojiImportName} onChange={(event) => setEmojiImportName(event.target.value)} placeholder="请输入表情名称"/></label><label>保存分组<select value={emojiImportGroupId} onChange={(event) => setEmojiImportGroupId(event.target.value)}>{emojiGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}<option value="__new__">＋ 新建分组</option></select></label>{emojiImportGroupId === '__new__' && <label>新分组名称<input value={emojiImportGroupName} onChange={(event) => setEmojiImportGroupName(event.target.value)} placeholder="请输入分组名称"/></label>}<label>表情 URL<input value={emojiImportUrl} onChange={(event) => setEmojiImportUrl(event.target.value)} placeholder="https://example.com/emoji.png" inputMode="url"/></label><input ref={emojiFileInput} className="emoji-import-file-input" type="file" accept="image/*" multiple onChange={(event) => { setEmojiImportFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = '' }}/><button type="button" className="emoji-import-choose-file" onClick={() => emojiFileInput.current?.click()}>{emojiImportFiles.length ? `已选 ${emojiImportFiles.length} 张本地图片` : '选择本地图片（可多选）'}</button>{emojiImportError && <p className="emoji-import-error" role="alert">{emojiImportError}</p>}<footer><button type="button" onClick={() => setEmojiImportOpen(false)}>取消</button><button type="button" className="emoji-import-confirm" onClick={() => { void importEmojiContent() }}>导入</button></footer></section></div>}
    {editingMessageId && <div className="message-edit-scrim" onClick={() => setEditingMessageId(null)}><section className="message-edit-dialog" role="dialog" aria-modal="true" aria-label="编辑消息" onClick={(event) => event.stopPropagation()}><strong>编辑消息</strong><textarea value={editDraft} onChange={(event) => setEditDraft(event.target.value)}/><div><button type="button" onClick={() => setEditingMessageId(null)}>取消</button><button type="button" className="confirm-message-edit" disabled={!editDraft.trim()} onClick={saveMessageEdit}>保存</button></div></section></div>}
  </div></main>
}

export default App
