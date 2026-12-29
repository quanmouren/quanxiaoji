import { useEffect, useMemo, useRef, useState } from 'react'
import { pinyin } from 'pinyin-pro'
import { ArrowLeft, Bot, ChevronRight, Pin, QrCode, Search, Tags, User, UserPlus, Users, Megaphone } from 'lucide-react'
import './ChatHome.css'
import './ChatHomeOverrides.css'
import MomentsPage from './MomentsPage'
import './DiscoveryList.css'
import UserAvatar from './UserAvatar'
import { getProfileWechatId } from './profileSettings'
import { getActiveAccount, updateAccount } from './accountStore'
import addContactIcon from './assets/txl-jiahaoyou.png'
import groupChatIcon from './assets/txl-qunliao.png'
import newFriendIcon from './assets/txl-xindepy.jpg'
import groupListIcon from './assets/xtl-qunliao.png'
import publicAccountIcon from './assets/txl-gzh.png'
import contactTagIcon from './assets/txl-biaoqian.png'
import momentsDiscoveryIcon from './assets/fx-pyq.png'
import scanDiscoveryIcon from './assets/fx-sys.png'
import shakeDiscoveryIcon from './assets/fx-yyy.png'
import nearbyDiscoveryIcon from './assets/fx-fjdr.png'
import bottleDiscoveryIcon from './assets/fx-plp.png'
import messageAddIcon from './assets/xxlb-jiahao.png'
import defaultAvatar from './assets/Default avatar.png'
import messageTabIcon from './assets/dilan-1.1.png'
import messageTabSelectedIcon from './assets/dilan-1.2.png'
import contactsTabIcon from './assets/txl-1.1.png'
import contactsTabSelectedIcon from './assets/txl-1.2.png'
import discoveryTabIcon from './assets/fx-1.1.png'
import discoveryTabSelectedIcon from './assets/fx-1.2.png'
import profileTabIcon from './assets/wo-1.1.png'
import profileTabSelectedIcon from './assets/wo-1.2.png'
import walletMenuIcon from './assets/wo-qianbao.png'
import favoriteMenuIcon from './assets/wo-shoucang.png'
import albumMenuIcon from './assets/wo-xiangce.png'
import cardMenuIcon from './assets/wo-kabao.png'
import stickerMenuIcon from './assets/wo-biaoqing.png'
import settingsMenuIcon from './assets/wo-shezhi.png'
import { loadEmojiGroups } from './emojiStore'
import { formatTimeLabel, parseMessageDate } from './chatTime'
import GroupSelectionPage from './GroupSelectionPage'
import { importSillyTavernCard, saveImportedCharacterWorldbook } from './sillyTavernCard'
import type { StoryPresetRegexRule } from './storyStore'

type Message = { id: string; role: 'user' | 'assistant'; content: string; time: string; sentAt?: string }
type CustomRole = { id: string; name: string; nickname?: string; realName?: string; birthday: string; note: string; appellation: string; persona: string; photo: string; userWeatherLocation?: ChatTarget['userWeatherLocation']; emojiGroupIds?: string[]; worldbookIds?: string[]; cardWorldbookIds?: string[]; cardWorldbookTitles?: string[]; cardRegexRules?: StoryPresetRegexRule[]; sillyTavernCard?: boolean; bilingualReplies?: boolean; vectorMemoryEnabled?: boolean; autoArchiveEnabled?: boolean; archiveIntervalMessages?: number; recentMessagesToSend?: number; memoryRetrievalCount?: number; memorySimilarityThreshold?: number; replyMinCount?: number; replyMaxCount?: number; proactiveMessagesEnabled?: boolean; proactiveMinWaitMinutes?: number; proactiveMaxWaitMinutes?: number }
type RoleDraft = Omit<CustomRole, 'id'>
export type ChatTarget = { id: string; name: string; nickname?: string; realName?: string; birthday?: string; note?: string; appellation?: string; persona?: string; photo?: string; userWeatherLocation?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number; timezone?: string }; emojiGroupIds?: string[]; worldbookIds?: string[]; cardWorldbookIds?: string[]; cardWorldbookTitles?: string[]; cardRegexRules?: StoryPresetRegexRule[]; sillyTavernCard?: boolean; bilingualReplies?: boolean; vectorMemoryEnabled?: boolean; autoArchiveEnabled?: boolean; archiveIntervalMessages?: number; recentMessagesToSend?: number; memoryRetrievalCount?: number; memorySimilarityThreshold?: number; replyMinCount?: number; replyMaxCount?: number; proactiveMessagesEnabled?: boolean; proactiveMinWaitMinutes?: number; proactiveMaxWaitMinutes?: number; type?: 'direct' | 'group'; groupId?: string; members?: ChatTarget[]; createdAt?: number; unreadCount?: number; nameCustomized?: boolean }
export const getRoleDisplayName = (role: Pick<ChatTarget, 'note' | 'nickname' | 'realName' | 'name'>) => role.note?.trim() || role.nickname?.trim() || role.realName?.trim() || role.name
export type LiveConversationUpdate = { storageId: string; preview: string; lastMessageAt?: number; typing: boolean; assistantMessageCount: number }
type ChatHomeProps = { initialTab: HomeTab; onTabChange: (tab: HomeTab) => void; onOpenChat: (target: ChatTarget) => void; onBackHome: () => void; isActive: boolean; liveConversations?: Record<string, LiveConversationUpdate>; activeStorageId?: string | null; openedTargets?: ChatTarget[] }
export type HomeTab = '消息' | '通讯录' | '发现' | '我'
const tabs: HomeTab[] = ['消息', '通讯录', '发现', '我']
const alphabetIndex = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
type ContactGroup = { letter: string; contacts: CustomRole[] }
function groupContactsByPinyin(contacts: CustomRole[]): ContactGroup[] {
  const groups = new Map<string, Array<{ contact: CustomRole; fullPinyin: string }>>()
  for (const contact of contacts) {
    const name = getRoleDisplayName(contact).trim()
    const firstPinyin = name ? pinyin(name[0], { pattern: 'first', toneType: 'none' }).toUpperCase() : ''
    const letter = /^[A-Z]$/.test(firstPinyin) ? firstPinyin : '#'
    const fullPinyin = pinyin(name, { toneType: 'none' }).replace(/\s+/g, '').toLocaleLowerCase('zh-CN')
    const group = groups.get(letter) ?? []
    group.push({ contact, fullPinyin })
    groups.set(letter, group)
  }
  return [...groups.entries()]
    .sort(([left], [right]) => alphabetIndex.indexOf(left) - alphabetIndex.indexOf(right))
    .map(([letter, entries]) => ({ letter, contacts: entries.sort((a, b) => a.fullPinyin.localeCompare(b.fullPinyin, 'zh-CN')).map(({ contact }) => contact) }))
}
const discoveryItems = [
  { label: '朋友圈', icon: momentsDiscoveryIcon },
  { label: '扫一扫', icon: scanDiscoveryIcon },
  { label: '摇一摇', icon: shakeDiscoveryIcon },
  { label: '附近的人', icon: nearbyDiscoveryIcon },
  { label: '漂流瓶', icon: bottleDiscoveryIcon },
]
const profileMenuItems = [
  { label: '钱包', iconImage: walletMenuIcon, color: 'wallet' },
  { label: '收藏', iconImage: favoriteMenuIcon, color: 'favorites' },
  { label: '相册', iconImage: albumMenuIcon, color: 'album' },
  { label: '卡包', iconImage: cardMenuIcon, color: 'cards' },
  { label: '表情', iconImage: stickerMenuIcon, color: 'stickers' },
  { label: '设置', iconImage: settingsMenuIcon, color: 'settings' },
]

const emptyRoleDraft: RoleDraft = { name: '', birthday: '', note: '', appellation: '', persona: '', photo: '', worldbookIds: [], cardWorldbookIds: [], cardWorldbookTitles: [], cardRegexRules: [], sillyTavernCard: false, bilingualReplies: false, vectorMemoryEnabled: false, autoArchiveEnabled: false, archiveIntervalMessages: 200, recentMessagesToSend: 40, memoryRetrievalCount: 4, memorySimilarityThreshold: 0.35, replyMinCount: 2, replyMaxCount: 4 }
const createRoleId = () => globalThis.crypto?.randomUUID?.() ?? `role-${Date.now()}-${Math.random().toString(36).slice(2)}`
type ConversationItem = { target: ChatTarget; preview: string; lastMessageAt?: number; timestamp: number; storageId: string; assistantMessageCount: number }
type ConversationPreference = { unread?: boolean; pinned?: boolean }
const CONVERSATION_PREFERENCES_KEY = 'mira-conversation-preferences'
const CONVERSATION_READ_COUNTS_KEY = 'mira-conversation-read-counts'
function loadConversationPreferences(): Record<string, ConversationPreference> {
  try { return JSON.parse(localStorage.getItem(CONVERSATION_PREFERENCES_KEY) ?? '{}') as Record<string, ConversationPreference> } catch { return {} }
}
function loadConversationReadCounts(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(CONVERSATION_READ_COUNTS_KEY) ?? '{}') as Record<string, number> } catch { return {} }
}
const loadSavedGroups = (): ChatTarget[] => {
  try {
    const value = JSON.parse(localStorage.getItem('mira-groups') ?? '[]') as ChatTarget[]
    if (!Array.isArray(value)) return []
    const savedRoles = JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as ChatTarget[]
    const rolesById = new Map((Array.isArray(savedRoles) ? savedRoles : []).map((role) => [role.id, role]))
    const currentUser: ChatTarget = {
      id: 'current-user',
      name: localStorage.getItem('mira-profile-nickname')?.trim() || 'User',
      nickname: localStorage.getItem('mira-profile-nickname')?.trim() || 'User',
      realName: localStorage.getItem('mira-profile-real-name')?.trim() || '',
      photo: localStorage.getItem('mira-user-avatar') || defaultAvatar,
    }
    let changed = false
    const groups = value.filter((item) => item?.type === 'group' && item.groupId && item.name).map((group) => {
      const members = Array.isArray(group.members) ? group.members : []
      const updatedMembers = [...members.filter((member) => member.id !== currentUser.id).map((member) => {
        const role = rolesById.get(member.id)
        return role ? { ...member, name: role.name, realName: role.realName || role.name, nickname: role.nickname, note: role.note } : member
      }), currentUser]
      const memberName = group.nameCustomized ? group.name : updatedMembers.map(getRoleDisplayName).join('、')
      const membershipChanged = members.length !== updatedMembers.length || members.some((member, index) => {
        const updated = updatedMembers[index]
        return member.id !== updated?.id || member.name !== updated?.name || member.photo !== updated?.photo || member.nickname !== updated?.nickname || member.note !== updated?.note || member.realName !== updated?.realName
      })
      if (membershipChanged || group.name !== memberName) {
        changed = true
        return { ...group, name: memberName, members: updatedMembers }
      }
      return group
    })
    if (changed) localStorage.setItem('mira-groups', JSON.stringify(groups))
    return groups
  } catch { return [] }
}

export async function readDocxText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let endRecord = -1
  for (let i = Math.max(0, bytes.length - 65_557); i <= bytes.length - 22; i++) {
    if (view.getUint32(i, true) === 0x06054b50) endRecord = i
  }
  if (endRecord < 0) throw new Error('无法读取DOCX文件')
  let cursor = view.getUint32(endRecord + 16, true)
  const entries = view.getUint16(endRecord + 10, true)
  const decoder = new TextDecoder()
  let xml: string | undefined
  for (let i = 0; i < entries && cursor < bytes.length; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break
    const method = view.getUint16(cursor + 10, true)
    const compressedSize = view.getUint32(cursor + 20, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extraLength = view.getUint16(cursor + 30, true)
    const commentLength = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    if (name === 'word/document.xml') {
      const localNameLength = view.getUint16(localOffset + 26, true)
      const localExtraLength = view.getUint16(localOffset + 28, true)
      const dataStart = localOffset + 30 + localNameLength + localExtraLength
      const compressed = bytes.slice(dataStart, dataStart + compressedSize)
      if (method === 0) xml = decoder.decode(compressed)
      else if (method === 8) {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat))
        xml = decoder.decode(await new Response(stream).arrayBuffer())
      }
      break
    }
    cursor += 46 + nameLength + extraLength + commentLength
  }
  if (!xml) throw new Error('无法读取DOCX文档内容')
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const paragraphs = [...document.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'p')]
  return paragraphs.map((paragraph) => [...paragraph.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 't')].map((node) => node.textContent ?? '').join('')).filter(Boolean).join('\n')
}

/** WeChat-inspired navigation and lightweight conversation/contact lists. */
export default function ChatHome({ initialTab, onTabChange, onOpenChat, onBackHome, isActive, liveConversations = {}, activeStorageId, openedTargets = [] }: ChatHomeProps) {
  const [tab, setTab] = useState<HomeTab>(initialTab)
  const [profile, setProfile] = useState(() => ({
    nickname: localStorage.getItem('mira-profile-nickname') ?? 'User',
    realName: localStorage.getItem('mira-profile-real-name') ?? '',
    wechatId: getProfileWechatId(),
  }))
  const [editingProfile, setEditingProfile] = useState(false)
  const [contactMenuOpen, setContactMenuOpen] = useState(false)
  const [selectingGroup, setSelectingGroup] = useState(false)
  const [createRoleOpen, setCreateRoleOpen] = useState(false)
  const [roleValidationMessage, setRoleValidationMessage] = useState('')
  const [roleDraft, setRoleDraft] = useState<RoleDraft>(emptyRoleDraft)
  const [customRoles, setCustomRoles] = useState<CustomRole[]>(() => {
    try { return JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as CustomRole[] } catch { return [] }
  })
  useEffect(() => {
    const updateRole = (event: Event) => {
      const role = (event as CustomEvent<CustomRole & { deleted?: boolean }>).detail
      if (!role?.id || role.id === 'mira') return
      if (role.deleted) {
        setCustomRoles((current) => current.filter((item) => item.id !== role.id))
        return
      }
      setCustomRoles((current) => current.some((item) => item.id === role.id)
        ? current.map((item) => item.id === role.id ? { ...item, ...role } : item)
        : [...current, role])
    }
    window.addEventListener('mira-role-updated', updateRole)
    return () => window.removeEventListener('mira-role-updated', updateRole)
  }, [])
  const [groups, setGroups] = useState<ChatTarget[]>(loadSavedGroups)
  const validOpenedTargets = useMemo(() => openedTargets.filter((target) => target.type === 'group' || target.id === 'mira' || customRoles.some((role) => role.id === target.id)), [openedTargets, customRoles])
  const contactsListRef = useRef<HTMLElement>(null)
  const contactGroupRefs = useRef(new Map<string, HTMLDivElement>())
  const indexPointerId = useRef<number | null>(null)
  const [activeContactLetter, setActiveContactLetter] = useState('')
  const contactGroups = useMemo(() => groupContactsByPinyin(customRoles), [customRoles])
  const visibleContactLetters = contactGroups.map(({ letter }) => letter)
  const selectContactIndex = (letter: string) => {
    setActiveContactLetter(letter)
    const list = contactsListRef.current
    const heading = contactGroupRefs.current.get(letter)
    if (!list || !heading) return
    list.scrollTo({ top: list.scrollTop + heading.getBoundingClientRect().top - list.getBoundingClientRect().top, behavior: 'smooth' })
  }
  const selectContactIndexAt = (clientY: number, index: HTMLDivElement) => {
    if (!visibleContactLetters.length) return
    let nearestLetter = ''
    let nearestDistance = Number.POSITIVE_INFINITY
    for (const child of Array.from(index.children)) {
      const bounds = child.getBoundingClientRect()
      const distance = Math.abs(clientY - (bounds.top + bounds.height / 2))
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestLetter = child.textContent ?? ''
      }
    }
    if (nearestLetter) selectContactIndex(nearestLetter)
  }
  const rolePhotoInput = useRef<HTMLInputElement>(null)
  const roleDocumentInput = useRef<HTMLInputElement>(null)
  const roleCardInput = useRef<HTMLInputElement>(null)
  const [draftNickname, setDraftNickname] = useState(profile.nickname)
  const [draftRealName, setDraftRealName] = useState(profile.realName)
  const [draftWechatId, setDraftWechatId] = useState(profile.wechatId)
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [conversationPreferences, setConversationPreferences] = useState(loadConversationPreferences)
  const [conversationReadCounts, setConversationReadCounts] = useState(loadConversationReadCounts)
  const [readCountsInitialized, setReadCountsInitialized] = useState(() => localStorage.getItem(CONVERSATION_READ_COUNTS_KEY) !== null)
  const [activeConversationMenu, setActiveConversationMenu] = useState<ConversationItem | null>(null)
  const [pendingClearConversation, setPendingClearConversation] = useState<ConversationItem | null>(null)
  const conversationLongPressTimer = useRef<number | null>(null)
  const conversationLongPressFired = useRef(false)
  const [emojiNames, setEmojiNames] = useState<Record<string, string>>({})
  const [showMoments, setShowMoments] = useState(false)
  useEffect(() => {
    if (!isActive) return
    const handleAndroidBack = () => {
      if (showMoments) {
        const momentsBackEvent = new Event('miru-moments-back', { cancelable: true })
        window.dispatchEvent(momentsBackEvent)
        if (!momentsBackEvent.defaultPrevented) setShowMoments(false)
        return
      }
      if (selectingGroup) { setSelectingGroup(false); setTab('消息'); onTabChange('消息'); return }
      if (editingProfile) { setEditingProfile(false); return }
      if (createRoleOpen) { setCreateRoleOpen(false); return }
      if (contactMenuOpen) { setContactMenuOpen(false); return }
      if (activeConversationMenu) { setActiveConversationMenu(null); return }
      if (pendingClearConversation) { setPendingClearConversation(null); return }
      if (tab !== '消息') { setTab('消息'); onTabChange('消息'); return }
      onBackHome()
    }
    window.addEventListener('miru-android-back', handleAndroidBack)
    return () => window.removeEventListener('miru-android-back', handleAndroidBack)
  }, [isActive, showMoments, selectingGroup, editingProfile, createRoleOpen, contactMenuOpen, activeConversationMenu, pendingClearConversation, tab, onTabChange, onBackHome])
  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  useEffect(() => {
    let mounted = true
    void loadEmojiGroups().then((groups) => {
      if (!mounted) return
      setEmojiNames(Object.fromEntries(groups.flatMap((group) => group.stickers.map((sticker) => [sticker.id, sticker.name?.trim() || '表情']))))
    }).catch(() => {})
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    let disposed = false
    const refreshConversations = () => {
      const request = indexedDB.open('mira-chat', 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('messages')) request.result.createObjectStore('messages', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        const database = request.result
        const get = database.transaction('messages', 'readonly').objectStore('messages').getAll()
        get.onsuccess = () => {
          database.close()
          if (disposed) return
          const stored = get.result as Array<{ id: string; messages?: Message[] }>
          const byId = new Map(stored.map((conversation) => [conversation.id, conversation.messages ?? []]))
          const targetsByStorageId = new Map<string, ChatTarget>()
          const targets: ChatTarget[] = [...groups, ...customRoles.map((role) => ({ ...role })), ...validOpenedTargets]
          for (const target of targets) {
            const storageId = target.type === 'group' ? `group:${target.groupId}` : target.id === 'mira' ? 'current' : `character:${target.id}`
            targetsByStorageId.set(storageId, target)
          }
          const items = [...targetsByStorageId.entries()].flatMap(([storageId, target]) => {
          const messages = byId.get(storageId) ?? []
          const latest = messages.reduce<{ message: Message; timestamp: number } | null>((current, message) => {
            const timestamp = parseMessageDate(message).getTime()
            if (!current || timestamp > current.timestamp) return { message, timestamp }
            return current
          }, null)
          if (!latest && target.type !== 'group' && !validOpenedTargets.some((opened) => (opened.type === 'group' ? `group:${opened.groupId}` : opened.id === 'mira' ? 'current' : `character:${opened.id}`) === storageId)) return []
          return [{
            target,
            preview: latest?.message.content.replace(/\[\[sticker:([^\]]+)\]\]/g, (_token, stickerId: string) => `[表情包：${emojiNames[stickerId] ?? '表情'}]`) ?? (target.type === 'group' ? '群聊已创建，发送第一条消息开始对话' : '嗨，我是 Mira。今天想聊点什么？'),
            lastMessageAt: latest?.timestamp,
            timestamp: latest?.timestamp ?? target.createdAt ?? 0,
            storageId,
            assistantMessageCount: messages.filter((message) => message.role === 'assistant').length,
          }]
          }).sort((a, b) => b.timestamp - a.timestamp)
          setConversations(items)
          if (!readCountsInitialized) {
            setConversationReadCounts(Object.fromEntries(items.map((item) => [item.storageId, item.assistantMessageCount])))
            setReadCountsInitialized(true)
          }
        }
      }
    }
    refreshConversations()
    window.addEventListener('mira-chat-messages-updated', refreshConversations)
    return () => { disposed = true; window.removeEventListener('mira-chat-messages-updated', refreshConversations) }
  }, [customRoles, emojiNames, groups, validOpenedTargets, readCountsInitialized])
  useEffect(() => {
    try { localStorage.setItem(CONVERSATION_PREFERENCES_KEY, JSON.stringify(conversationPreferences)) } catch { /* Keep current preferences for this session. */ }
  }, [conversationPreferences])
  useEffect(() => {
    if (readCountsInitialized) try { localStorage.setItem(CONVERSATION_READ_COUNTS_KEY, JSON.stringify(conversationReadCounts)) } catch { /* Keep read markers for this session. */ }
  }, [conversationReadCounts, readCountsInitialized])
  useEffect(() => {
    if (!activeStorageId) return
    const live = liveConversations[activeStorageId]
    if (!live) return
    setConversationReadCounts((current) => ({ ...current, [activeStorageId]: Math.max(current[activeStorageId] ?? 0, live.assistantMessageCount) }))
  }, [activeStorageId, liveConversations])
  const saveConversationPreference = (item: ConversationItem, preference: Partial<ConversationPreference>) => {
    setConversationPreferences((current) => ({ ...current, [item.storageId]: { ...current[item.storageId], ...preference } }))
  }
  const clearConversationLongPress = () => {
    if (conversationLongPressTimer.current !== null) window.clearTimeout(conversationLongPressTimer.current)
    conversationLongPressTimer.current = null
  }
  const openConversationMenu = (item: ConversationItem) => { clearConversationLongPress(); setActiveConversationMenu(item) }
  const beginConversationLongPress = (event: React.PointerEvent<HTMLButtonElement>, item: ConversationItem) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    conversationLongPressFired.current = false
    clearConversationLongPress()
    conversationLongPressTimer.current = window.setTimeout(() => {
      conversationLongPressFired.current = true
      setActiveConversationMenu(item)
    }, 500)
  }
  const clearChatMemory = () => {
    const item = pendingClearConversation
    if (!item) return
    const request = indexedDB.open('mira-chat', 1)
    request.onerror = () => window.alert('清空聊天记忆失败，请稍后重试')
    request.onsuccess = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('messages')) { database.close(); setPendingClearConversation(null); setConversations((current) => current.filter((entry) => entry.storageId !== item.storageId)); return }
      const transaction = database.transaction('messages', 'readwrite')
      transaction.objectStore('messages').delete(item.storageId)
      transaction.oncomplete = () => {
        database.close()
        setConversations((current) => current.filter((entry) => entry.storageId !== item.storageId))
        setConversationPreferences((current) => { const next = { ...current }; delete next[item.storageId]; return next })
        setConversationReadCounts((current) => { const next = { ...current }; delete next[item.storageId]; return next })
        setPendingClearConversation(null)
      }
      transaction.onerror = () => { database.close(); window.alert('清空聊天记忆失败，请稍后重试') }
    }
  }
  const displayConversations = useMemo(() => {
    const byStorageId = new Map(conversations.map((item) => [item.storageId, item]))
    for (const target of validOpenedTargets) {
      const storageId = target.type === 'group' ? `group:${target.groupId}` : target.id === 'mira' ? 'current' : `character:${target.id}`
      if (!byStorageId.has(storageId)) byStorageId.set(storageId, { target, preview: target.type === 'group' ? '群聊已创建，发送第一条消息开始对话' : '嗨，我是 Mira。今天想聊点什么？', timestamp: target.createdAt ?? 0, storageId, assistantMessageCount: 0 })
    }
    return [...byStorageId.values()].map((item) => {
      const live = liveConversations[item.storageId]
      return live ? { ...item, preview: live.preview, lastMessageAt: live.lastMessageAt, timestamp: live.lastMessageAt ?? item.timestamp, assistantMessageCount: live.assistantMessageCount } : item
    }).sort((a, b) => {
    const aPinned = conversationPreferences[a.storageId]?.pinned ? 1 : 0
    const bPinned = conversationPreferences[b.storageId]?.pinned ? 1 : 0
    return bPinned - aPinned || b.timestamp - a.timestamp
    })
  }, [conversations, conversationPreferences, liveConversations, validOpenedTargets])
  const changeTab = (next: HomeTab) => { setTab(next); setContactMenuOpen(false); onTabChange(next) }
  const openProfileEditor = () => {
    setDraftNickname(profile.nickname)
    setDraftRealName(profile.realName)
    setDraftWechatId(profile.wechatId)
    setEditingProfile(true)
  }
  const saveProfile = () => {
    const nickname = draftNickname.trim()
    const realName = draftRealName.trim()
    const wechatId = draftWechatId.trim()
    if (!nickname || !wechatId) { window.alert('昵称和微信号不能为空'); return }
    const nextProfile = { nickname, realName, wechatId }
    localStorage.setItem('mira-profile-nickname', nickname)
    localStorage.setItem('mira-profile-real-name', realName)
    localStorage.setItem('mira-profile-wechat-id', wechatId)
    updateAccount(getActiveAccount().id, { name: nickname })
    window.dispatchEvent(new Event('mira-profile-changed'))
    setProfile(nextProfile)
    setEditingProfile(false)
  }
  const importRolePersona = async (file?: File) => {
    if (!file) return
    try {
      const text = /\.txt$/i.test(file.name) || file.type === 'text/plain' ? await file.text() : await readDocxText(file)
      if (!text.trim()) throw new Error('文档中没有可导入的文字')
      setRoleDraft((draft) => ({ ...draft, persona: text }))
      setRoleValidationMessage('')
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '文档导入失败，请检查文件格式')
    }
  }
  const importRoleCard = async (file?: File) => {
    if (!file) return
    try {
      const card = await importSillyTavernCard(file)
      const bookId = card.worldbook ? await saveImportedCharacterWorldbook(card.worldbook) : ''
      setRoleDraft((draft) => ({ ...draft, name: card.name, persona: card.persona, ...(card.photo ? { photo: card.photo } : {}), sillyTavernCard: true, cardRegexRules: card.regexRules ?? [], cardWorldbookIds: bookId ? [bookId] : [], cardWorldbookTitles: card.worldbook ? [card.worldbook.title] : [], worldbookIds: [...new Set([...(draft.worldbookIds ?? []), ...(bookId ? [bookId] : [])])] }))
      setRoleValidationMessage('')
    } catch (error) {
      setRoleValidationMessage(error instanceof Error ? error.message : '角色卡导入失败，请检查 PNG 或 JSON 文件')
    }
  }
  const completeRole = () => {
    const name = roleDraft.name.trim()
    const persona = roleDraft.persona.trim()
    if (!name || !persona) {
      setRoleValidationMessage('真实姓名和角色人设为必填项')
      return
    }
    try {
      const role: CustomRole = { ...roleDraft, name, persona, id: createRoleId() }
      const nextRoles = [...customRoles, role]
      localStorage.setItem('mira-custom-roles', JSON.stringify(nextRoles))
      setCustomRoles(nextRoles)
      setRoleDraft(emptyRoleDraft)
      setRoleValidationMessage('')
      setCreateRoleOpen(false)
    } catch {
      setRoleValidationMessage('角色保存失败，请重试或选择较小的角色照片')
    }
  }
  const openRoleCreator = () => {
    setContactMenuOpen(false)
    setRoleDraft(emptyRoleDraft)
    setRoleValidationMessage('')
    setCreateRoleOpen(true)
  }
  const openGroupPicker = () => {
    setContactMenuOpen(false)
    setSelectingGroup(true)
  }
  const createGroup = (group: ChatTarget) => {
    const nextGroups = [group, ...groups.filter((item) => item.groupId !== group.groupId)]
    try { localStorage.setItem('mira-groups', JSON.stringify(nextGroups)) } catch { window.alert('群聊保存失败，请检查设备存储空间'); return false }
    setGroups(nextGroups)
    setSelectingGroup(false)
    setTab('消息')
    onTabChange('消息')
    return true
  }
  const readRolePhoto = (file?: File) => {
    if (!file) return
    const image = new Image()
    const objectUrl = URL.createObjectURL(file)
    image.onload = () => {
      const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) { URL.revokeObjectURL(objectUrl); setRoleValidationMessage('图片读取失败，请重试'); return }
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      setRoleDraft((draft) => ({ ...draft, photo: canvas.toDataURL('image/jpeg', 0.82) }))
      setRoleValidationMessage('')
      URL.revokeObjectURL(objectUrl)
    }
    image.onerror = () => { URL.revokeObjectURL(objectUrl); setRoleValidationMessage('图片读取失败，请重试') }
    image.src = objectUrl
  }
  if (selectingGroup) return <GroupSelectionPage friends={customRoles.map((role) => ({ ...role, type: 'direct' as const }))} onBack={() => { setSelectingGroup(false); setTab('消息'); onTabChange('消息') }} onComplete={createGroup} />
  if (showMoments) return <MomentsPage onBack={() => setShowMoments(false)} />

  return <main className="app-shell"><div className="phone chat-home-phone">
    <header className={editingProfile ? 'wx-header wx-profile-edit-header' : `wx-header${contactMenuOpen ? ' wx-contact-menu-open' : ''}${tab === '消息' ? ' wx-messages-header' : ''}`}>{editingProfile ? <><button className="wx-profile-back" aria-label="返回" onClick={() => setEditingProfile(false)}><ArrowLeft size={21}/></button><strong>个人资料</strong><button className="wx-profile-save" onClick={saveProfile}>保存</button></> : <><button className="invisible-home-hitbox" aria-label="返回手机桌面" onClick={onBackHome}/><strong>{tab === '消息' ? '消息' : tab}</strong>{(tab === '通讯录' || tab === '消息') && <><button className={`wx-add-contact${tab === '消息' ? ' wx-message-add-contact' : ''}`} aria-label="添加朋友" aria-expanded={contactMenuOpen} onClick={() => setContactMenuOpen((open) => !open)}><img src={tab === '消息' ? messageAddIcon : addContactIcon} alt=""/></button>{contactMenuOpen && <div className={`wx-contact-popover${tab === '消息' ? ' wx-message-contact-popover' : ''}`}><button onClick={openGroupPicker}><img src={groupChatIcon} alt=""/><span>发起群聊</span></button><button onClick={openRoleCreator}><img src={addContactIcon} alt=""/><span>添加朋友</span></button></div>}</>}</>}</header>
    {(tab === '通讯录' || tab === '消息') && createRoleOpen && <div className="create-role-overlay" onClick={() => setCreateRoleOpen(false)}><section className="create-role-dialog" role="dialog" aria-modal="true" aria-label="创建角色" onClick={(event) => event.stopPropagation()}>
      <header className="create-role-header"><button type="button" onClick={() => setCreateRoleOpen(false)}>取消</button><strong>创建角色</strong><button type="button" className={'create-role-complete' + (!roleDraft.name.trim() || !roleDraft.persona.trim() ? ' is-disabled' : '')} aria-disabled={!roleDraft.name.trim() || !roleDraft.persona.trim()} onClick={completeRole}>完成</button></header>
      {roleValidationMessage && <div className="create-role-validation" role="alert">{roleValidationMessage}</div>}
      <div className="create-role-fields">
        {!roleDraft.sillyTavernCard && <div className="create-role-photo-row"><span>角色照片</span><button type="button" className="create-role-photo" onClick={() => rolePhotoInput.current?.click()}>{roleDraft.photo ? <img src={roleDraft.photo} alt="角色照片预览"/> : <span>＋</span>}</button><input ref={rolePhotoInput} type="file" accept="image/*" hidden onChange={(event) => { readRolePhoto(event.target.files?.[0]); event.currentTarget.value = '' }}/></div>}
        <label>真实姓名<input value={roleDraft.name} placeholder="必填" onChange={(event) => { setRoleDraft({ ...roleDraft, name: event.target.value }); setRoleValidationMessage('') }}/></label>
        {!roleDraft.sillyTavernCard && <><label>角色生日<input value={roleDraft.birthday} placeholder="选填" onChange={(event) => setRoleDraft({ ...roleDraft, birthday: event.target.value })}/></label><label>角色备注<input value={roleDraft.note} placeholder="选填" onChange={(event) => setRoleDraft({ ...roleDraft, note: event.target.value })}/></label><label>对用户的称呼<input value={roleDraft.appellation} placeholder="选填" onChange={(event) => setRoleDraft({ ...roleDraft, appellation: event.target.value })}/></label></>}
        {roleDraft.sillyTavernCard && <div className="role-editor-worldbook-section"><header><strong>角色自带世界书</strong><span>{roleDraft.cardWorldbookIds?.length ?? 0} 本</span></header>{roleDraft.cardWorldbookTitles?.length ? <div className="role-editor-worldbook-empty">{roleDraft.cardWorldbookTitles.join('、')} 已导入并绑定到该角色</div> : <div className="role-editor-worldbook-empty">这张角色卡不包含世界书条目</div>}</div>}
        <div className="create-role-persona"><div><span>角色人设 <em>必填</em></span><div className="create-role-import-actions"><button type="button" onClick={() => roleDocumentInput.current?.click()}>导入 DOCX/TXT</button><button type="button" onClick={() => roleCardInput.current?.click()}>导入酒馆角色卡</button></div><input ref={roleDocumentInput} type="file" accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={(event) => { void importRolePersona(event.target.files?.[0]); event.currentTarget.value = '' }}/><input ref={roleCardInput} type="file" accept=".png,.json,image/png,application/json" hidden onChange={(event) => { void importRoleCard(event.target.files?.[0]); event.currentTarget.value = '' }}/></div><textarea value={roleDraft.persona} placeholder="请输入角色人设，或导入 DOCX/TXT / SillyTavern 角色卡" onChange={(event) => { setRoleDraft({ ...roleDraft, persona: event.target.value }); setRoleValidationMessage('') }}/></div>
      </div>
    </section></div>}
    {tab === '消息' && <section className="wx-content wx-messages-page"><div className="wx-search"><Search size={15}/><span>搜索</span></div>{displayConversations.map(({ target, preview, lastMessageAt, storageId, assistantMessageCount: savedAssistantMessageCount }) => {
      const live = liveConversations[storageId]
      const displayPreview = live ? live.preview.replace(/\[\[sticker:([^\]]+)\]\]/g, (_token, stickerId: string) => `[表情包：${emojiNames[stickerId] ?? '表情'}]`) : preview
      const displayLastMessageAt = live ? live.lastMessageAt : lastMessageAt
      const preference = conversationPreferences[storageId]
      const title = target.type === 'group' ? target.name : getRoleDisplayName(target)
      const assistantMessageCount = live?.assistantMessageCount ?? savedAssistantMessageCount
      const unreadCount = Math.max(preference?.unread ? 1 : 0, assistantMessageCount - (conversationReadCounts[storageId] ?? 0))
      const conversationItem: ConversationItem = { target, preview, lastMessageAt, timestamp: displayLastMessageAt ?? 0, storageId, assistantMessageCount }
      return <button className={'conversation-row' + (unreadCount > 0 ? ' conversation-unread' : '') + (preference?.pinned ? ' conversation-pinned' : '')} key={storageId} onPointerDown={(event) => beginConversationLongPress(event, conversationItem)} onPointerMove={(event) => { if (conversationLongPressTimer.current !== null && event.pointerType !== 'mouse') clearConversationLongPress() }} onPointerUp={clearConversationLongPress} onPointerCancel={clearConversationLongPress} onContextMenu={(event) => { event.preventDefault(); openConversationMenu(conversationItem) }} onClick={() => { if (conversationLongPressFired.current) { conversationLongPressFired.current = false; return } saveConversationPreference(conversationItem, { unread: false }); setConversationReadCounts((current) => ({ ...current, [storageId]: assistantMessageCount })); onOpenChat(target) }}><span className={'contact-avatar ' + (target.id === 'mira' ? 'mira-avatar' : 'custom-contact-avatar')}>{target.photo ? <img src={target.photo} alt=""/> : target.id === 'mira' ? <><Bot size={24}/><i/></> : <User size={20}/>}</span>{unreadCount > 0 && <span className="conversation-unread-badge" aria-label={`${unreadCount}条未读回复`}>{unreadCount}</span>}<span className="conversation-copy"><span className="conversation-heading"><strong>{title}</strong>{preference?.pinned && <Pin size={13} className="conversation-pin-icon"/>}</span><span className="conversation-preview">{live?.typing ? <span className="conversation-typing" role="status" aria-label="正在等待回复"><span/><span/><span/></span> : displayPreview}</span></span>{displayLastMessageAt !== undefined && <time className="conversation-time">{formatTimeLabel(new Date(displayLastMessageAt), new Date())}</time>}</button>
    })}</section>}
    {tab === '通讯录' && <div className="contacts-page-shell"><section className="wx-content wx-contacts-page" ref={contactsListRef}>
      <div className="wx-search"><Search size={15}/><span>搜索</span></div>
      <div className="contact-shortcuts">{[[UserPlus,'新的朋友'],[Users,'群聊'],[Tags,'标签'],[Megaphone,'公众号']].map(([Icon,label])=><div className="contact-shortcut" key={label as string}><span className="shortcut-icon">{label === '新的朋友' ? <img src={newFriendIcon} alt=""/> : label === '群聊' ? <img src={groupListIcon} alt=""/> : label === '公众号' ? <img src={publicAccountIcon} alt=""/> : label === '标签' ? <img src={contactTagIcon} alt=""/> : <Icon size={18}/>}</span><strong>{label as string}</strong></div>)}</div>
      {contactGroups.map(({ letter, contacts }) => <div className="contact-group" key={letter}>
        <div className="contact-group-heading" ref={(element) => { if (element) contactGroupRefs.current.set(letter, element); else contactGroupRefs.current.delete(letter) }}>{letter}</div>
        {contacts.map((role) => <button className="contact-row" key={role.id} onClick={() => onOpenChat({ id: role.id, name: role.name, realName: role.realName || role.name, nickname: role.nickname, birthday: role.birthday, note: role.note, appellation: role.appellation, persona: role.persona, photo: role.photo, userWeatherLocation: role.userWeatherLocation, emojiGroupIds: role.emojiGroupIds, worldbookIds: role.worldbookIds, cardWorldbookIds: role.cardWorldbookIds, cardWorldbookTitles: role.cardWorldbookTitles, cardRegexRules: role.cardRegexRules, sillyTavernCard: role.sillyTavernCard, bilingualReplies: role.bilingualReplies, vectorMemoryEnabled: role.vectorMemoryEnabled, autoArchiveEnabled: role.autoArchiveEnabled, archiveIntervalMessages: role.archiveIntervalMessages, recentMessagesToSend: role.recentMessagesToSend, memoryRetrievalCount: role.memoryRetrievalCount, memorySimilarityThreshold: role.memorySimilarityThreshold, replyMinCount: role.replyMinCount, replyMaxCount: role.replyMaxCount, proactiveMessagesEnabled: role.proactiveMessagesEnabled, proactiveMinWaitMinutes: role.proactiveMinWaitMinutes, proactiveMaxWaitMinutes: role.proactiveMaxWaitMinutes })}>
          <span className={'contact-avatar ' + (role.id === 'mira' ? 'mira-avatar' : 'custom-contact-avatar')}>{role.photo ? <img src={role.photo} alt=""/> : role.id === 'mira' ? <Bot size={18}/> : <User size={18}/>}</span><strong>{getRoleDisplayName(role)}</strong>
        </button>)}
      </div>)}
    </section>
    {tab === '通讯录' && <div className="contacts-alphabet-index" role="navigation" aria-label="按首字母浏览联系人" onPointerDown={(event) => { indexPointerId.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); selectContactIndexAt(event.clientY, event.currentTarget) }} onPointerMove={(event) => { if (indexPointerId.current === event.pointerId) selectContactIndexAt(event.clientY, event.currentTarget) }} onPointerUp={(event) => { indexPointerId.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { indexPointerId.current = null }}>
      {visibleContactLetters.map((letter) => <span key={letter} className={activeContactLetter === letter ? 'active' : ''}>{letter}</span>)}
    </div>}</div>}
    {tab === '发现' && <section className="wx-content discovery-list">{discoveryItems.map(({ label, icon }) => label === '朋友圈' ? <button className="discovery-row" key={label} onClick={() => setShowMoments(true)}><span className="discovery-icon moments-entry"><img src={icon} alt=""/></span><strong>{label}</strong><ChevronRight size={15}/></button> : <div className="discovery-row" key={label}><span className="discovery-icon"><img src={icon} alt=""/></span><strong>{label}</strong><ChevronRight size={15}/></div>)}</section>}
    {editingProfile ? <section className="wx-content wx-profile-editor"><label>网名<input value={draftNickname} onChange={(event) => setDraftNickname(event.target.value)} placeholder="请输入网名" maxLength={30}/></label><label>真名<input value={draftRealName} onChange={(event) => setDraftRealName(event.target.value)} placeholder="选填" maxLength={30}/></label><label>微信号<input value={draftWechatId} onChange={(event) => setDraftWechatId(event.target.value)} placeholder="请输入微信号" maxLength={32}/></label></section> : <>{tab === '我' && <section className="wx-content wx-me-page"><div className="wx-profile-card"><UserAvatar className="profile-avatar"/><span className="wx-profile-copy"><strong>{profile.nickname}</strong><small>微信号：{profile.wechatId}</small></span><QrCode className="wx-profile-qr" size={20}/><button className="wx-profile-arrow" aria-label="编辑个人资料" onClick={openProfileEditor}><ChevronRight className="wx-profile-chevron" size={17}/></button></div><div className="wx-profile-groups">{[profileMenuItems.slice(0, 1), profileMenuItems.slice(1, 5), profileMenuItems.slice(5)].map((group, groupIndex) => <div className="wx-profile-menu" key={groupIndex}>{group.map(({ label, iconImage, color }, index) => <div className={'wx-profile-menu-row' + (index === group.length - 1 ? ' last' : '')} key={label}><span className={`wx-profile-menu-icon ${color}`}><img src={iconImage} alt=""/></span><strong>{label}</strong><ChevronRight size={16}/></div>)}</div>)}</div></section>}</>}
    {!editingProfile && <nav className="wx-tabs">{tabs.map((item) => <button key={item} className={tab === item ? 'selected' : ''} onClick={() => changeTab(item)}>{item === '消息' ? <img className="wx-tab-message-icon" src={tab === item ? messageTabSelectedIcon : messageTabIcon} alt=""/> : item === '通讯录' ? <img className="wx-tab-message-icon" src={tab === item ? contactsTabSelectedIcon : contactsTabIcon} alt=""/> : item === '发现' ? <img className="wx-tab-message-icon" src={tab === item ? discoveryTabSelectedIcon : discoveryTabIcon} alt=""/> : <img className="wx-tab-message-icon" src={tab === item ? profileTabSelectedIcon : profileTabIcon} alt=""/>}<span>{item}</span></button>)}</nav>}
    {activeConversationMenu && <div className="conversation-action-scrim" onClick={() => setActiveConversationMenu(null)}><section className="conversation-action-sheet" role="dialog" aria-modal="true" aria-label={`${activeConversationMenu.target.type === 'group' ? activeConversationMenu.target.name : getRoleDisplayName(activeConversationMenu.target)}聊天操作`} onClick={(event) => event.stopPropagation()}><strong>{activeConversationMenu.target.type === 'group' ? activeConversationMenu.target.name : getRoleDisplayName(activeConversationMenu.target)}</strong><button onClick={() => { saveConversationPreference(activeConversationMenu, { unread: !conversationPreferences[activeConversationMenu.storageId]?.unread }); setActiveConversationMenu(null) }}>{conversationPreferences[activeConversationMenu.storageId]?.unread ? '标为已读' : '标为未读'}</button><button onClick={() => { saveConversationPreference(activeConversationMenu, { pinned: !conversationPreferences[activeConversationMenu.storageId]?.pinned }); setActiveConversationMenu(null) }}>{conversationPreferences[activeConversationMenu.storageId]?.pinned ? '取消置顶' : '置顶该聊天'}</button><button className="conversation-clear-action" onClick={() => { setPendingClearConversation(activeConversationMenu); setActiveConversationMenu(null) }}>删除该聊天</button><button className="conversation-action-cancel" onClick={() => setActiveConversationMenu(null)}>取消</button></section></div>}
    {pendingClearConversation && <div className="conversation-clear-scrim" onClick={() => setPendingClearConversation(null)}><section className="conversation-clear-dialog" role="alertdialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><p>确定删除与“{pendingClearConversation.target.type === 'group' ? pendingClearConversation.target.name : getRoleDisplayName(pendingClearConversation.target)}”的聊天记忆吗？聊天记录将被清空，但好友不会删除。</p><div><button onClick={() => setPendingClearConversation(null)}>取消</button><button onClick={clearChatMemory}>确认删除</button></div></section></div>}
  </div></main>
}

