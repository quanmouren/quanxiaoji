import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core'
import { App } from '@capacitor/app'
import { NativeStatusBar } from './nativeStatusBar'
import { addChatNotificationOpenListener } from './chatNotifications'
import ChatScreen from './App'
import HomeScreen from './HomeScreen'
import ChatHome, { getRoleDisplayName, type ChatTarget, type HomeTab, type LiveConversationUpdate } from './ChatHome'
import RoleEditorPage from './RoleEditorPage'
import SettingsPage from './SettingsPage'
import GroupSettingsPage from './GroupSettingsPage'
import WorldbookPage from './WorldbookPage'
import StoryApp from './StoryApp'
import DeviceContactsApp from './DeviceContactsApp'
import ChatRecordSearchPage from './ChatRecordSearchPage'
import { readChatMessages, type StoredChatMessage } from './chatRecordSearch'
import './PhoneRouter.css'

type Page = 'home' | 'hub' | 'chat' | 'role-editor' | 'chat-records' | 'settings' | 'group-settings' | 'worldbook' | 'story' | 'device-contacts'
const getStorageId = (target: ChatTarget) => target.type === 'group' ? `group:${target.groupId ?? target.id}` : target.id === 'mira' ? 'current' : `character:${target.id}`

function loadGroupContacts(): ChatTarget[] {
  try {
    const customRoles = JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as ChatTarget[]
    return customRoles.map((role) => ({ ...role, type: 'direct' as const }))
  } catch { return [] }
}
function loadMiraWorldbookIds(): string[] {
  try {
    const profile = JSON.parse(localStorage.getItem('mira-role-profile') ?? 'null') as { worldbookIds?: unknown } | null
    return Array.isArray(profile?.worldbookIds) ? profile.worldbookIds.filter((id): id is string => typeof id === 'string') : []
  } catch { return [] }
}
function loadMiraTarget(): ChatTarget {
  try {
    const profile = JSON.parse(localStorage.getItem('mira-role-profile') ?? 'null') as Partial<ChatTarget> | null
    return { ...profile, id: 'mira', name: profile?.realName || profile?.name || 'Mira', realName: profile?.realName || profile?.name || 'Mira', nickname: profile?.nickname || '', type: 'direct', worldbookIds: loadMiraWorldbookIds() }
    } catch { return { id: 'mira', name: 'Mira', realName: 'Mira', nickname: '', type: 'direct', worldbookIds: loadMiraWorldbookIds() } }
}

/** Keeps chat sessions mounted while the user moves between app pages. */
export default function PhoneRouter() {
  const [page, setPage] = useState<Page>('home')
  const [hubTab, setHubTab] = useState<HomeTab>('消息')
  const [chatTarget, setChatTarget] = useState<ChatTarget>(loadMiraTarget)
  const [mountedChatTargets, setMountedChatTargets] = useState<ChatTarget[]>(() => [loadMiraTarget()])
  const [openedStorageIds, setOpenedStorageIds] = useState<string[]>([])
  const [liveConversations, setLiveConversations] = useState<Record<string, LiveConversationUpdate>>({})
  const updateLiveConversation = useCallback((update: LiveConversationUpdate) => {
    setLiveConversations((current) => {
      const previous = current[update.storageId]
      if (previous && previous.preview === update.preview && previous.lastMessageAt === update.lastMessageAt && previous.typing === update.typing && previous.assistantMessageCount === update.assistantMessageCount) return current
      return { ...current, [update.storageId]: update }
    })
  }, [])
  const [activeStorageId, setActiveStorageId] = useState<string | null>(null)
  const [chatReturnPage, setChatReturnPage] = useState<'hub' | 'story'>('hub')
  const pageRef = useRef(page)
  const chatTargetRef = useRef(chatTarget)
  const chatReturnPageRef = useRef(chatReturnPage)
  pageRef.current = page
  chatTargetRef.current = chatTarget
  chatReturnPageRef.current = chatReturnPage
  const [settingsInitialSection, setSettingsInitialSection] = useState<'main' | 'personalization'>('main')
  const [recordMessages, setRecordMessages] = useState<StoredChatMessage[]>([])
  const [recordLoading, setRecordLoading] = useState(false)
  const [recordError, setRecordError] = useState('')
  const [pendingJumpMessageId, setPendingJumpMessageId] = useState<string | null>(null)

  const openRoleChatRecords = () => {
    if (chatTarget.type === 'group') return
    setRecordLoading(true)
    setRecordError('')
    void readChatMessages(getStorageId(chatTarget)).then((messages) => setRecordMessages(messages)).catch((error: unknown) => {
      setRecordError(error instanceof Error ? error.message : '读取聊天记录失败')
      setRecordMessages([])
    }).finally(() => setRecordLoading(false))
    setPage('chat-records')
  }
  const jumpFromChatRecords = (messageId: string) => {
    const storageId = getStorageId(chatTarget)
    const isMounted = mountedChatTargets.some((target) => getStorageId(target) === storageId)
    if (!isMounted) setMountedChatTargets((current) => [...current, chatTarget])
    setPendingJumpMessageId(messageId)
    setActiveStorageId(storageId)
    setPage('chat')
  }

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    let removeListener: (() => void) | undefined
    void App.addListener('backButton', () => {
      const currentPage = pageRef.current
      if (currentPage === 'home') {
        void App.exitApp()
      } else if (currentPage === 'hub') {
        window.dispatchEvent(new Event('miru-android-back'))
      } else if (currentPage === 'chat') {
        setActiveStorageId(null)
        if (chatReturnPageRef.current === 'story') setPage('story')
        else { setHubTab('消息'); setPage('hub') }
      } else if (currentPage === 'settings') {
        const backEvent = new Event('miru-android-back', { cancelable: true })
        window.dispatchEvent(backEvent)
        if (!backEvent.defaultPrevented) setPage('home')
      } else if (currentPage === 'worldbook') {
        const backEvent = new Event('miru-android-back', { cancelable: true })
        window.dispatchEvent(backEvent)
        if (!backEvent.defaultPrevented) setPage('home')
      } else if (currentPage === 'chat-records') {
        setPage('role-editor')
      } else if (currentPage === 'group-settings' || currentPage === 'role-editor') {
        const target = chatTargetRef.current
        setActiveStorageId(getStorageId(target))
        setPage('chat')
      } else {
        setPage('home')
      }
    }).then((listener) => {
      if (disposed) void listener.remove()
      else removeListener = () => { void listener.remove() }
    }).catch((error) => console.warn('注册 Android 返回手势失败', error))

    return () => {
      disposed = true
      removeListener?.()
    }
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return

    let frame = 0
    let lastAppearance = ''
    const updateSystemStatusBar = () => {
      // Most pages use `.phone`; the worldbook is a separate full-screen route.
      // Include both so route changes never leave the previous page's bar behind.
      const statusHost = Array.from(document.querySelectorAll<HTMLElement>('.phone, .worldbook-page'))
        .find((element) => element.getClientRects().length > 0)
      if (!statusHost) return

      const rootChannels = getComputedStyle(statusHost).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [247, 247, 248]
      const topBar = statusHost.querySelector<HTMLElement>(
        '.wx-header, .group-settings-header, .moments-header, .settings-subheader, .settings-main-header, .chat-header, .worldbook-header, .role-editor-page-header, .story-header, .device-contacts-header'
      )
      const explicitStatusBarColor = statusHost.dataset.statusBarColor
      const topBarChannels = topBar
        ? getComputedStyle(topBar).backgroundColor.match(/[\d.]+/g)?.map(Number)
        : undefined
      const alpha = topBarChannels && topBarChannels.length > 3 ? topBarChannels[3] : 1
      const explicitChannels = explicitStatusBarColor?.match(/[\da-f]{2}/gi)?.map((channel) => parseInt(channel, 16))
      const channels = explicitChannels?.length === 3 || explicitChannels?.length === 4
        ? explicitChannels.slice(-3)
        : [0, 1, 2].map((index) => Math.round(
          (topBarChannels?.[index] ?? rootChannels[index]) * alpha + rootChannels[index] * (1 - alpha)
        ))
      const color = `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
      const explicitAlpha = explicitChannels?.length === 4 ? explicitChannels[0] / 255 : 1
      const isDark = (channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114) < 150
      const style = isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light
      const transparent = statusHost.dataset.statusBarTransparent === 'true'
      const surface = transparent ? 'transparent' : explicitAlpha < 1
        ? `rgba(${channels.join(', ')}, ${explicitAlpha})`
        : color
      const nativeColor = transparent ? '#00000000' : explicitAlpha < 1
        ? `#${explicitChannels![0].toString(16).padStart(2, '0')}${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
        : color
      // Keep the CSS safe-area strip painted too (Android 15 uses transparent
      // system bars, so setting only the native Window color is not sufficient).
      if (statusHost.style.getPropertyValue('--status-bar-surface') !== surface) {
        statusHost.style.setProperty('--status-bar-surface', surface)
      }
      const appearance = `${nativeColor}:${style}`
      if (appearance === lastAppearance) return
      lastAppearance = appearance

      void SystemBars.setStyle({ style, bar: SystemBarType.StatusBar })
        .then(() => NativeStatusBar.setBackground({ color: nativeColor }))
        .catch((error) => console.warn('同步 Android 状态栏样式失败', error))
    }

    const scheduleUpdate = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(updateSystemStatusBar)
    }
    const observer = new MutationObserver(scheduleUpdate)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'data-status-bar-color', 'data-status-bar-transparent'],
      childList: true,
      subtree: true,
    })
    scheduleUpdate()

    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  const openChat = useCallback((target: ChatTarget) => {
    setChatReturnPage('hub')
    const storageId = getStorageId(target)
    setOpenedStorageIds((current) => current.includes(storageId) ? current : [...current, storageId])
    setChatTarget(target)
    setMountedChatTargets((current) => current.some((item) => getStorageId(item) === storageId)
      ? current.map((item) => getStorageId(item) === storageId ? target : item)
      : [...current, target])
    setActiveStorageId(storageId)
    setPage('chat')
  }, [])
  const openStoryWechat = useCallback((target: ChatTarget) => {
    setChatReturnPage('story')
    const storageId = getStorageId(target)
    setOpenedStorageIds((current) => current.includes(storageId) ? current : [...current, storageId])
    setChatTarget(target)
    setMountedChatTargets((current) => current.some((item) => getStorageId(item) === storageId)
      ? current.map((item) => getStorageId(item) === storageId ? target : item)
      : [...current, target])
    setActiveStorageId(storageId)
    setPage('chat')
  }, [])
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    let removeListener: (() => void) | undefined
    void addChatNotificationOpenListener(({ conversationId, characterName }) => {
      let target: ChatTarget
      if (conversationId === 'current') {
        const miraTarget = loadMiraTarget()
        target = { ...miraTarget, name: characterName || miraTarget.name }
      } else if (conversationId.startsWith('group:')) {
        const groupId = conversationId.slice('group:'.length)
        let savedGroup: ChatTarget | undefined
        try {
          const groups = JSON.parse(localStorage.getItem('mira-groups') ?? '[]') as ChatTarget[]
          savedGroup = groups.find((group) => group.groupId === groupId || group.id === groupId)
        } catch { /* Use notification details if the saved group cannot be loaded. */ }
        target = savedGroup ? { ...savedGroup, type: 'group' } : { id: groupId, groupId, name: characterName || '群聊', type: 'group' }
      } else {
        const roleId = conversationId.startsWith('character:') ? conversationId.slice('character:'.length) : conversationId
        let savedRole: ChatTarget | undefined
        try {
          const roles = JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as ChatTarget[]
          savedRole = roles.find((role) => role.id === roleId)
        } catch { /* Use notification details if the saved role cannot be loaded. */ }
        target = savedRole ? { ...savedRole, type: 'direct' } : { id: roleId, name: characterName || '微信联系人', type: 'direct' }
      }
      setHubTab('消息')
      openChat(target)
    }).then((listener) => {
      if (disposed) void listener.remove()
      else removeListener = () => { void listener.remove() }
    }).catch((error) => console.warn('注册通知跳转监听失败', error))
    return () => { disposed = true; removeListener?.() }
  }, [openChat])
  const updateMountedTarget = (updated: ChatTarget) => {
    setChatTarget(updated)
    setMountedChatTargets((current) => current.map((target) => getStorageId(target) === getStorageId(updated) ? updated : target))
  }
  const showChat = () => { setActiveStorageId(getStorageId(chatTarget)); setPage('chat') }

  return <>
    <div hidden={page !== 'home'}><main className="app-shell"><HomeScreen onOpenChat={() => { setHubTab('消息'); setPage('hub') }} onOpenContacts={() => setPage('device-contacts')} onOpenSettings={() => { setActiveStorageId(null); setSettingsInitialSection('main'); setPage('settings') }} onOpenWallpaperSettings={() => { setActiveStorageId(null); setSettingsInitialSection('personalization'); setPage('settings') }} onOpenWorldbook={() => setPage('worldbook')} onOpenStory={() => setPage('story')}/></main></div>
    {page === 'device-contacts' && <DeviceContactsApp onBack={() => setPage('home')}/>}
    {page === 'worldbook' && <WorldbookPage onBack={() => setPage('home')}/>}
    {page === 'story' && <div className="story-page-shell"><StoryApp onBack={() => setPage('home')} onOpenWechat={openStoryWechat}/></div>}
    {page === 'settings' && <SettingsPage initialSection={settingsInitialSection} onBackHome={() => setPage('home')}/>}
    {page === 'group-settings' && <GroupSettingsPage group={chatTarget} contacts={loadGroupContacts()} onBack={showChat} onRename={(name) => {
      try {
        const saved = JSON.parse(localStorage.getItem('mira-groups') ?? '[]') as ChatTarget[]
        const renamed = saved.map((group) => group.groupId === (chatTarget.groupId ?? chatTarget.id) ? { ...group, name, nameCustomized: true } : group)
        localStorage.setItem('mira-groups', JSON.stringify(renamed))
        updateMountedTarget({ ...chatTarget, name, nameCustomized: true })
        return true
      } catch {
        window.alert('群聊名称保存失败，请稍后重试')
        return false
      }
    }} onMembersChange={(members) => {
      try {
        const saved = JSON.parse(localStorage.getItem('mira-groups') ?? '[]') as ChatTarget[]
        const groupId = chatTarget.groupId ?? chatTarget.id
        const nextName = chatTarget.nameCustomized ? chatTarget.name : members.map(getRoleDisplayName).join('、')
        const updated = saved.map((group) => group.groupId === groupId ? { ...group, members, name: nextName } : group)
        localStorage.setItem('mira-groups', JSON.stringify(updated))
        updateMountedTarget({ ...chatTarget, members, name: nextName })
        return true
      } catch {
        window.alert('群成员更新失败，请稍后重试')
        return false
      }
    }} onClearChat={() => {
      const request = indexedDB.open('mira-chat', 1)
      request.onsuccess = () => {
        const transaction = request.result.transaction('messages', 'readwrite')
        transaction.objectStore('messages').delete(`group:${chatTarget.groupId ?? chatTarget.id}`)
        transaction.oncomplete = showChat
      }
    }}/>} 
    {(page === 'role-editor' || page === 'chat-records') && <div hidden={page !== 'role-editor'}><RoleEditorPage character={chatTarget} onCancel={showChat} onFindChatRecords={openRoleChatRecords} onSave={(updated) => { updateMountedTarget(updated); showChat() }}/></div>}
    {page === 'chat-records' && <ChatRecordSearchPage characterName={getRoleDisplayName(chatTarget)} messages={recordMessages} loading={recordLoading} error={recordError} onBack={() => setPage('role-editor')} onOpenMessage={jumpFromChatRecords}/>}
    <div hidden={page !== 'hub'}><ChatHome initialTab={hubTab} onTabChange={setHubTab} onOpenChat={openChat} onBackHome={() => { setActiveStorageId(null); setPage('home') }} isActive={page === 'hub'} liveConversations={liveConversations} activeStorageId={activeStorageId} openedTargets={mountedChatTargets.filter((target) => openedStorageIds.includes(getStorageId(target)))}/></div>
    {mountedChatTargets.map((target) => {
      const storageId = getStorageId(target)
      const isCurrentChat = activeStorageId === storageId
      const chatTitle = target.type === 'group' ? target.name : getRoleDisplayName(target)
      return <div key={storageId} hidden={page !== 'chat' || !isCurrentChat}><div className="chat-route"><ChatScreen onBack={() => { setActiveStorageId(null); if (chatReturnPage === 'story') setPage('story'); else { setHubTab('消息'); setPage('hub') } }} onConversationUpdate={updateLiveConversation} onPendingJumpHandled={() => setPendingJumpMessageId(null)} pendingJumpMessageId={isCurrentChat ? pendingJumpMessageId : null} onEditCharacter={() => { setActiveStorageId(null); setPage('role-editor') }} onOpenGroupSettings={() => { setActiveStorageId(null); setPage('group-settings') }} isActive={page === 'chat' && isCurrentChat} conversationType={target.type} groupMemberCount={target.members?.length ?? 0} conversationId={target.groupId ?? target.id} characterName={target.nickname?.trim() || target.name} characterRealName={target.realName || target.name} characterNote={target.note} displayName={chatTitle} characterPersona={target.persona} characterPhoto={target.photo} characterEmojiGroupIds={target.type === 'group' ? [...new Set(target.members?.flatMap((member) => member.emojiGroupIds ?? []) ?? [])] : target.emojiGroupIds} characterReplyMinCount={target.replyMinCount} characterReplyMaxCount={target.replyMaxCount} characterWorldbookIds={[...new Set([...(target.worldbookIds ?? []), ...(target.cardWorldbookIds ?? [])])]} characterBilingualReplies={target.bilingualReplies} vectorMemoryEnabled={target.vectorMemoryEnabled} autoArchiveEnabled={target.autoArchiveEnabled} archiveIntervalMessages={target.archiveIntervalMessages} recentMessagesToSend={target.recentMessagesToSend} memoryRetrievalCount={target.memoryRetrievalCount} memorySimilarityThreshold={target.memorySimilarityThreshold} proactiveMessagesEnabled={target.type !== 'group' && target.proactiveMessagesEnabled} proactiveMinWaitMinutes={target.proactiveMinWaitMinutes} proactiveMaxWaitMinutes={target.proactiveMaxWaitMinutes} userWeatherLocation={target.type !== 'group' ? target.userWeatherLocation : undefined}/></div></div>
    })}
  </>
}

