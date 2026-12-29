import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Apple, CalendarDays, Camera, Check, Clock3, Folder, Globe, Image, LayoutGrid, Mail, MessageCircle, Music, Phone, Settings, Sparkles } from 'lucide-react'
import './HomeScreen.css'
import wallpaper from './assets/wallpaper.jpeg'
import { HOME_WALLPAPER_CHANGED_EVENT, HOME_WALLPAPER_URL_KEY, loadHomeWallpaper } from './homeWallpaper'
import wechatIcon from './assets/wechat.png'
import phoneIcon from './assets/Phone.png'
import messagesIcon from './assets/Messages.png'
import safariIcon from './assets/Safari.png'
import mailIcon from './assets/Mail.png'
import fileIcon from './assets/file.png'
import clockIcon from './assets/Clock.png'
import photosIcon from './assets/Photos.png'
import cameraIcon from './assets/Camera.png'
import musicIcon from './assets/Music.png'
import settingsIcon from './assets/Settings.png'
import appStoreIcon from './assets/App Store.png'
import worldbookIcon from './assets/sjs-icon.png'
import juqingIcon from './assets/JuQing.png'
import yusheIcon from './assets/Yushe.png'
import contactsIcon from './assets/zm-txl.png'

type HomeScreenProps = { onOpenChat: () => void; onOpenContacts: () => void; onOpenSettings: () => void; onOpenWallpaperSettings: () => void; onOpenWorldbook: () => void; onOpenStory?: () => void }
type AppId = 'wechat' | 'contacts' | 'worldbook' | 'photos' | 'camera' | 'music' | 'files' | 'clock' | 'settings' | 'phone' | 'messages' | 'chrome' | 'mail' | 'appStore' | 'juqing' | 'yushe'
type AppDefinition = { id: AppId; name: string; icon: typeof Phone; className: string; image?: string }
type WallpaperEffect = 'none' | 'soft' | 'dim' | 'vivid'
type HomeWidget = 'clock' | 'calendar'
type LauncherTool = 'effects' | 'widgets' | 'settings' | null

const apps: AppDefinition[] = [
  { id: 'files', name: '文件', icon: Folder, className: 'files-icon', image: fileIcon },
  { id: 'clock', name: '时钟', icon: Clock3, className: 'clock-icon', image: clockIcon },
  { id: 'wechat', name: '微信', icon: Image, className: 'chat-app-icon' },
  { id: 'contacts', name: '通讯录', icon: Image, className: 'contacts-app-icon', image: contactsIcon },
  { id: 'worldbook', name: '微信读书', icon: Image, className: 'worldbook-icon', image: worldbookIcon },
  { id: 'juqing', name: '剧情', icon: Image, className: 'juqing-icon', image: juqingIcon },
  { id: 'yushe', name: '预设', icon: Image, className: 'yushe-icon', image: yusheIcon },
  { id: 'photos', name: '相册', icon: Image, className: 'photos-icon', image: photosIcon },
  { id: 'camera', name: '相机', icon: Camera, className: 'camera-icon', image: cameraIcon },
  { id: 'music', name: '音乐', icon: Music, className: 'music-icon', image: musicIcon },
  { id: 'settings', name: '设置', icon: Settings, className: 'settings-app-icon', image: settingsIcon },
  { id: 'phone', name: '电话', icon: Phone, className: 'phone-icon' },
  { id: 'appStore', name: 'App Store', icon: Apple, className: 'app-store-icon', image: appStoreIcon },
  { id: 'messages', name: '信息', icon: MessageCircle, className: 'messages-icon', image: messagesIcon },
  { id: 'chrome', name: 'Safari', icon: Globe, className: 'chrome-icon', image: safariIcon },
  { id: 'mail', name: '邮件', icon: Mail, className: 'mail-icon', image: mailIcon },
]

const initialHome: AppId[] = ['files', 'clock', 'wechat', 'contacts', 'photos', 'camera', 'music', 'settings', 'appStore', 'worldbook']
const initialDock: AppId[] = ['messages', 'chrome', 'mail', 'phone']
const HOME_PAGES_STORAGE_KEY = 'mira-home-app-pages'

function loadHomePages(): AppId[][] {
  try {
    const saved = JSON.parse(localStorage.getItem(HOME_PAGES_STORAGE_KEY) ?? 'null') as unknown
    if (Array.isArray(saved)) {
      const pages = saved.map((page) => Array.isArray(page)
        ? page.filter((id): id is AppId => typeof id === 'string' && apps.some((app) => app.id === id))
        : [])
      while (pages.length < 4) pages.push([])
      if (!pages.some((page) => page.includes('juqing'))) pages[0].push('juqing')
      if (!pages.some((page) => page.includes('yushe'))) pages[0].push('yushe')
      if (!pages.some((page) => page.includes('contacts'))) pages[0].push('contacts')
      return pages
    }
  } catch { /* Use the default launcher layout when saved data is unavailable. */ }
  return [[...initialHome, 'juqing', 'yushe'], [], [], []]
}

/** Android-style launcher shown when the simulated phone is switched on. */
export default function HomeScreen({ onOpenChat, onOpenContacts, onOpenSettings, onOpenWallpaperSettings, onOpenWorldbook, onOpenStory }: HomeScreenProps) {
  const [wallpaperSource, setWallpaperSource] = useState(() => localStorage.getItem(HOME_WALLPAPER_URL_KEY) || wallpaper)
  const [wallpaperStatusBarColor, setWallpaperStatusBarColor] = useState('#11121e')
  const [wallpaperTextTone, setWallpaperTextTone] = useState<'light' | 'dark'>('light')
  const [wallpaperEffect, setWallpaperEffect] = useState<WallpaperEffect>(() => (localStorage.getItem('mira-home-wallpaper-effect') as WallpaperEffect | null) || 'none')
  const [homeWidget, setHomeWidget] = useState<HomeWidget | null>(() => localStorage.getItem('mira-home-widget') as HomeWidget | null)
  const [showAppLabels, setShowAppLabels] = useState(() => localStorage.getItem('mira-home-show-labels') !== 'false')
  const [layoutLocked, setLayoutLocked] = useState(() => localStorage.getItem('mira-home-layout-locked') === 'true')
  const [desktopEditOpen, setDesktopEditOpen] = useState(false)
  const [pinchScale, setPinchScale] = useState(1)
  const [pageSwipeOffset, setPageSwipeOffset] = useState(0)
  const [activeLauncherTool, setActiveLauncherTool] = useState<LauncherTool>(null)
  const [clockNow, setClockNow] = useState(() => new Date())
  const homePhoneRef = useRef<HTMLDivElement>(null)
  const homeGridRef = useRef<HTMLDivElement>(null)
  const pinchScreenOrigin = useRef({ x: 0, y: 0 })
  const [homePages, setHomePages] = useState<AppId[][]>(loadHomePages)
  const [activeHomePage, setActiveHomePage] = useState(0)
  const [dockApps, setDockApps] = useState<AppId[]>(initialDock)
  const [editing, setEditing] = useState(false)
  const [draggedApp, setDraggedApp] = useState<AppId | null>(null)
  const [dragPreview, setDragPreview] = useState<{ x: number; y: number } | null>(null)
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressTriggered = useRef(false)
  const dragSource = useRef<'home' | 'dock' | null>(null)
  const dragSourcePage = useRef(0)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const pageSwipeStart = useRef<{ x: number; y: number } | null>(null)
  const pageSwitchTimer = useRef<number | null>(null)
  const scheduledPageRef = useRef<number | null>(null)
  const pressedApp = useRef<AppId | null>(null)
  const activePointers = useRef(new Map<number, { x: number; y: number }>())
  const pinchStartDistance = useRef<number | null>(null)
  const pinchRecognized = useRef(false)
  const populatedHomePageIndices = homePages.reduce<number[]>((indices, page, index) => {
    if (page.length > 0) indices.push(index)
    return indices
  }, [])

  useEffect(() => {
    localStorage.setItem(HOME_PAGES_STORAGE_KEY, JSON.stringify(homePages))
  }, [homePages])

  useEffect(() => {
    setHomePages((pages) => {
      const hasJuqing = pages.some((page) => page.includes('juqing'))
      const hasYushe = pages.some((page) => page.includes('yushe'))
      if (hasJuqing && hasYushe) return pages
      const nextPages = pages.map((page) => [...page])
      while (nextPages.length < 4) nextPages.push([])
      if (!hasJuqing) nextPages[0].push('juqing')
      if (!hasYushe) nextPages[0].push('yushe')
      return nextPages
    })
  }, [])

  useEffect(() => {
    if (draggedApp) return
    if (homePages[activeHomePage]?.length) return
    const firstPopulatedPage = homePages.findIndex((page) => page.length > 0)
    if (firstPopulatedPage >= 0) setActiveHomePage(firstPopulatedPage)
  }, [homePages, activeHomePage, draggedApp])

  useEffect(() => {
    if (!homeWidget) return
    const timer = window.setInterval(() => setClockNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [homeWidget])

  useEffect(() => {
    let disposed = false
    let objectUrl: string | null = null
    const refreshWallpaper = async () => {
      const url = localStorage.getItem(HOME_WALLPAPER_URL_KEY)
      if (url) {
        if (objectUrl) URL.revokeObjectURL(objectUrl)
        objectUrl = null
        setWallpaperSource(url)
        return
      }
      try {
        const image = await loadHomeWallpaper()
        if (disposed) return
        if (objectUrl) URL.revokeObjectURL(objectUrl)
        objectUrl = image ? URL.createObjectURL(image) : null
        setWallpaperSource(objectUrl || wallpaper)
      } catch {
        if (!disposed) setWallpaperSource(wallpaper)
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === HOME_WALLPAPER_URL_KEY) void refreshWallpaper()
    }
    window.addEventListener(HOME_WALLPAPER_CHANGED_EVENT, refreshWallpaper)
    window.addEventListener('storage', onStorage)
    void refreshWallpaper()
    return () => {
      disposed = true
      window.removeEventListener(HOME_WALLPAPER_CHANGED_EVENT, refreshWallpaper)
      window.removeEventListener('storage', onStorage)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [])

  useEffect(() => {
    const image = new window.Image()
    const sampleTopEdge = () => {
      const element = homePhoneRef.current
      if (!element || !image.naturalWidth || !image.naturalHeight) return
      const { width, height } = element.getBoundingClientRect()
      if (!width || !height) return
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
      const offsetY = (height - image.naturalHeight * scale) / 2
      const sourceY = Math.max(0, Math.min(image.naturalHeight - 1, Math.floor(-offsetY / scale)))
      const sourceHeight = Math.max(1, Math.min(image.naturalHeight - sourceY, 1 / scale))
      const canvas = document.createElement('canvas')
      canvas.width = 24
      canvas.height = 1
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return
      try {
        context.drawImage(image, 0, sourceY, image.naturalWidth, sourceHeight, 0, 0, canvas.width, 1)
        const pixels = context.getImageData(0, 0, canvas.width, 1).data
        const channels = [0, 0, 0]
        for (let x = 0; x < canvas.width; x += 1) {
          for (let channel = 0; channel < 3; channel += 1) channels[channel] += pixels[x * 4 + channel]
        }
        const color = `#${channels.map((value) => Math.round(value / canvas.width).toString(16).padStart(2, '0')).join('')}`
        setWallpaperStatusBarColor(color)

        const brightnessCanvas = document.createElement('canvas')
        brightnessCanvas.width = 24
        brightnessCanvas.height = 24
        const brightnessContext = brightnessCanvas.getContext('2d', { willReadFrequently: true })
        if (brightnessContext) {
          brightnessContext.drawImage(image, 0, 0, brightnessCanvas.width, brightnessCanvas.height)
          const brightnessPixels = brightnessContext.getImageData(0, 0, brightnessCanvas.width, brightnessCanvas.height).data
          let totalBrightness = 0
          for (let pixel = 0; pixel < brightnessPixels.length; pixel += 4) {
            totalBrightness += brightnessPixels[pixel] * 0.299 + brightnessPixels[pixel + 1] * 0.587 + brightnessPixels[pixel + 2] * 0.114
          }
          const averageBrightness = totalBrightness / (brightnessPixels.length / 4)
          setWallpaperTextTone(averageBrightness >= 145 ? 'dark' : 'light')
        }
      } catch {
        // Cross-origin wallpaper URLs can block canvas sampling; keep the fallback surface.
      }
    }
    image.onload = sampleTopEdge
    try {
      const sourceUrl = new URL(wallpaperSource, window.location.href)
      if (['http:', 'https:'].includes(sourceUrl.protocol) && sourceUrl.origin !== window.location.origin) image.crossOrigin = 'anonymous'
    } catch { /* Bundled and blob URLs can be sampled without a remote CORS request. */ }
    image.src = wallpaperSource
    const resizeObserver = new ResizeObserver(sampleTopEdge)
    if (homePhoneRef.current) resizeObserver.observe(homePhoneRef.current)
    window.addEventListener('resize', sampleTopEdge)
    return () => {
      image.onload = null
      resizeObserver.disconnect()
      window.removeEventListener('resize', sampleTopEdge)
    }
  }, [wallpaperSource])

  const startLongPress = (id: AppId) => {
    longPressTriggered.current = false
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
    longPressTimer.current = setTimeout(() => {
      longPressTriggered.current = true
      setEditing(true)
      setDraggedApp(id)
      setDragPreview(dragStart.current)
    }, 500)
  }

  const cancelLongPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }

  const handlePointerDown = (id: AppId, source: 'home' | 'dock') => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* Pointer capture is optional. */ }
    dragSource.current = source
    dragSourcePage.current = activeHomePage
    pressedApp.current = id
    dragStart.current = { x: event.clientX, y: event.clientY }
    if (layoutLocked && !editing) return
    if (editing) {
      setDraggedApp(id)
      setDragPreview({ x: event.clientX, y: event.clientY })
    } else startLongPress(id)
  }

  const handleHomePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') return
    const target = event.target as HTMLElement
    const startedOnEditControl = target.closest('.launcher-edit-header, .launcher-page-dots, .launcher-edit-toolbar, .launcher-tool-page')
    if (desktopEditOpen && (activeLauncherTool || startedOnEditControl)) return
    pageSwipeStart.current = target.closest('.launcher-app, .launcher-dock')
      ? null
      : { x: event.clientX, y: event.clientY }
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (activePointers.current.size === 2 && !editing && !desktopEditOpen) {
      cancelLongPress()
      dragStart.current = null
      pressedApp.current = null
      dragSource.current = null
      setDraggedApp(null)
      setDragPreview(null)
      const [first, second] = [...activePointers.current.values()]
      pageSwipeStart.current = null
      setPageSwipeOffset(0)
      pinchStartDistance.current = Math.hypot(first.x - second.x, first.y - second.y)
      pinchRecognized.current = false
      setPinchScale(1)
      const gridRect = homeGridRef.current?.getBoundingClientRect()
      const phoneRect = homePhoneRef.current?.getBoundingClientRect()
      if (gridRect && phoneRect) pinchScreenOrigin.current = { x: phoneRect.left + phoneRect.width / 2 - gridRect.left, y: phoneRect.top + phoneRect.height / 2 - gridRect.top }
    }
  }

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch' && activePointers.current.has(event.pointerId)) {
      activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (activePointers.current.size >= 2 && pinchStartDistance.current !== null) {
        const [first, second] = [...activePointers.current.values()]
        const currentDistance = Math.hypot(first.x - second.x, first.y - second.y)
        setPinchScale(Math.max(0.9, Math.min(1, currentDistance / pinchStartDistance.current)))
        if (!pinchRecognized.current && currentDistance <= Math.min(pinchStartDistance.current * 0.9, pinchStartDistance.current - 16)) {
          pinchRecognized.current = true
          longPressTriggered.current = true
          cancelLongPress()
          dragStart.current = null
          pressedApp.current = null
          dragSource.current = null
          setEditing(false)
          setDraggedApp(null)
          setDragPreview(null)
          setActiveLauncherTool(null)
          setDesktopEditOpen(true)
        }
        return
      }
    }
    if (pageSwipeStart.current && activePointers.current.size === 1 && !editing && (!desktopEditOpen || activeLauncherTool === null)) {
      const dx = event.clientX - pageSwipeStart.current.x
      const dy = event.clientY - pageSwipeStart.current.y
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        const visiblePagePosition = populatedHomePageIndices.indexOf(activeHomePage)
        const hasAdjacentPage = dx < 0
          ? visiblePagePosition >= 0 && visiblePagePosition < populatedHomePageIndices.length - 1
          : visiblePagePosition > 0
        const width = homePhoneRef.current?.clientWidth ?? window.innerWidth
        setPageSwipeOffset(hasAdjacentPage ? Math.max(-width, Math.min(width, dx)) : 0)
      }
      return
    }
    if (!dragStart.current) return
    const dx = event.clientX - dragStart.current.x
    const dy = event.clientY - dragStart.current.y
    if (!editing && Math.hypot(dx, dy) > 12) {
      cancelLongPress()
      if (pressedApp.current && dragSource.current) {
        longPressTriggered.current = true
        setEditing(true)
        setDraggedApp(pressedApp.current)
        setDragPreview({ x: event.clientX, y: event.clientY })
      }
    }
    if ((editing || longPressTriggered.current) && (draggedApp || pressedApp.current)) {
      setDragPreview({ x: event.clientX, y: event.clientY })
      const phoneBounds = homePhoneRef.current?.getBoundingClientRect()
      const edge = phoneBounds && event.clientX < phoneBounds.left + 28 ? -1
        : phoneBounds && event.clientX > phoneBounds.right - 28 ? 1
          : 0
      const nextPage = activeHomePage + edge
      if (edge && nextPage >= 0 && nextPage < homePages.length && scheduledPageRef.current !== nextPage) {
        if (pageSwitchTimer.current !== null) window.clearTimeout(pageSwitchTimer.current)
        scheduledPageRef.current = nextPage
        pageSwitchTimer.current = window.setTimeout(() => {
          setActiveHomePage(nextPage)
          pageSwitchTimer.current = null
          scheduledPageRef.current = null
        }, 550)
      } else if (!edge) {
        if (pageSwitchTimer.current !== null) window.clearTimeout(pageSwitchTimer.current)
        pageSwitchTimer.current = null
        scheduledPageRef.current = null
      }
    }
  }

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') activePointers.current.delete(event.pointerId)
    if (pinchRecognized.current) {
      cancelLongPress()
      dragStart.current = null
      pressedApp.current = null
      setDraggedApp(null)
      setDragPreview(null)
      if (activePointers.current.size === 0) {
        pinchRecognized.current = false
        pinchStartDistance.current = null
      }
      setPageSwipeOffset(0)
      return
    }
    if (pageSwipeStart.current) {
      const dx = event.clientX - pageSwipeStart.current.x
      const dy = event.clientY - pageSwipeStart.current.y
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2 && !editing && (!desktopEditOpen || activeLauncherTool === null)) {
        const visiblePagePosition = populatedHomePageIndices.indexOf(activeHomePage)
        const nextPage = populatedHomePageIndices[visiblePagePosition + (dx < 0 ? 1 : -1)]
        if (nextPage !== undefined) setActiveHomePage(nextPage)
      }
      pageSwipeStart.current = null
      setPageSwipeOffset(0)
    }
    if (editing && draggedApp) {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-drop-zone]')
      const zone = target?.dataset.dropZone
      if (zone === 'home' || zone === 'dock') {
        const pageIndex = target?.dataset.pageIndex ? Number(target.dataset.pageIndex) : activeHomePage
        moveApp(zone, target?.dataset.appId as AppId | undefined, pageIndex)
      }
    }
    setDraggedApp(null)
    if (pageSwitchTimer.current !== null) window.clearTimeout(pageSwitchTimer.current)
    pageSwitchTimer.current = null
    scheduledPageRef.current = null
    cancelLongPress()
    dragStart.current = null
    pressedApp.current = null
    if (activePointers.current.size < 2) pinchStartDistance.current = null
    if (activePointers.current.size === 0 && !desktopEditOpen) setPinchScale(1)
    setDragPreview(null)
  }

  const handlePointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    activePointers.current.delete(event.pointerId)
    pageSwipeStart.current = null
    setPageSwipeOffset(0)
    if (pageSwitchTimer.current !== null) window.clearTimeout(pageSwitchTimer.current)
    pageSwitchTimer.current = null
    scheduledPageRef.current = null
    cancelLongPress()
    dragStart.current = null
    pressedApp.current = null
    setDraggedApp(null)
    setDragPreview(null)
    pinchRecognized.current = false
    pinchStartDistance.current = null
    setPinchScale(1)
  }

  const moveApp = (target: 'home' | 'dock', targetId?: AppId, targetPage = activeHomePage) => {
    if (!editing || !draggedApp || !dragSource.current) return
    const source = dragSource.current
    const sourcePage = dragSourcePage.current
    const destinationPage = target === 'home' ? Math.max(0, Math.min(homePages.length - 1, targetPage)) : 0
    if (source === target && (source !== 'home' || sourcePage === destinationPage) && (!targetId || targetId === draggedApp)) return
    if (target === 'dock' && source === 'home' && dockApps.length >= 4) return

    const sourceItems = source === 'home' ? [...homePages[sourcePage]] : [...dockApps]
    const sameList = source === target && (source !== 'home' || sourcePage === destinationPage)
    const targetItems = sameList ? sourceItems : target === 'home' ? [...homePages[destinationPage]] : [...dockApps]
    const sourceIndex = sourceItems.indexOf(draggedApp)
    if (sourceIndex < 0) return
    sourceItems.splice(sourceIndex, 1)
    const targetIndex = targetId ? targetItems.indexOf(targetId) : targetItems.length
    const insertAt = Math.max(0, targetIndex < 0 ? targetItems.length : targetIndex)
    targetItems.splice(insertAt, 0, draggedApp)

    if (sameList) {
      if (source === 'home') setHomePages((pages) => pages.map((page, index) => index === sourcePage ? targetItems : page))
      else setDockApps(targetItems.slice(0, 4))
    } else {
      if (source === 'home') setHomePages((pages) => pages.map((page, index) => index === sourcePage ? sourceItems : page))
      else setDockApps(sourceItems)
      if (target === 'home') setHomePages((pages) => pages.map((page, index) => index === destinationPage ? targetItems : page))
      else setDockApps(targetItems.slice(0, 4))
    }
    dragSource.current = target
    if (target === 'home') dragSourcePage.current = destinationPage
    setDraggedApp(null)
  }

  const finishEditing = () => {
    setEditing(false)
    longPressTriggered.current = false
    dragStart.current = null
    pressedApp.current = null
    cancelLongPress()
    setDraggedApp(null)
    setDragPreview(null)
    dragSource.current = null
  }

  const finishDesktopEditing = () => {
    finishEditing()
    setActiveLauncherTool(null)
    setDesktopEditOpen(false)
    pinchRecognized.current = false
    pinchStartDistance.current = null
    setPinchScale(1)
    activePointers.current.clear()
  }

  const renderApp = (id: AppId, source: 'home' | 'dock') => {
    const app = apps.find((item) => item.id === id)!
    const Icon = app.icon
    const isWechat = id === 'wechat'
    return <button
      key={`${source}-${id}`}
      className={`launcher-app ${source === 'dock' ? 'dock-launcher-app' : ''}${editing ? ' is-editing' : ''}${draggedApp === id ? ' is-dragged' : ''}`}
      aria-label={app.name}
      onClick={() => { if (!editing && !desktopEditOpen && !longPressTriggered.current && !pinchRecognized.current) { if (isWechat) onOpenChat(); else if (id === 'contacts') onOpenContacts(); else if (id === 'settings') onOpenSettings(); else if (id === 'worldbook') onOpenWorldbook(); else if (id === 'juqing') onOpenStory?.() } }}
      onPointerDown={handlePointerDown(id, source)}
      onPointerMove={handlePointerMove}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      draggable={false}
    >
      <span className={`launcher-icon ${app.className}${isWechat ? ' chat-app-icon' : ''}`}>
        {isWechat ? <img className="chat-app-image" src={wechatIcon} alt=""/> : id === 'phone' ? <img className="launcher-phone-image" src={phoneIcon} alt=""/> : app.image ? <img className="launcher-app-image" src={app.image} alt=""/> : <Icon size={26}/>}
      </span>
      <span className={source === 'dock' ? 'dock-app-label' : 'launcher-app-label'}>{app.name}</span>
    </button>
  }

  const wallpaperFilter = wallpaperEffect === 'soft' ? 'blur(2px) saturate(1.08)' : wallpaperEffect === 'dim' ? 'brightness(.68)' : wallpaperEffect === 'vivid' ? 'saturate(1.35) contrast(1.03)' : 'none'
  const setEffect = (effect: WallpaperEffect) => {
    setWallpaperEffect(effect)
    localStorage.setItem('mira-home-wallpaper-effect', effect)
  }
  const chooseWidget = (widget: HomeWidget | null) => {
    setHomeWidget(widget)
    if (widget) localStorage.setItem('mira-home-widget', widget)
    else localStorage.removeItem('mira-home-widget')
  }
  const changeLabels = (visible: boolean) => {
    setShowAppLabels(visible)
    localStorage.setItem('mira-home-show-labels', String(visible))
  }
  const changeLayoutLock = (locked: boolean) => {
    setLayoutLocked(locked)
    localStorage.setItem('mira-home-layout-locked', String(locked))
  }
  const formattedClock = `${String(clockNow.getHours()).padStart(2, '0')}:${String(clockNow.getMinutes()).padStart(2, '0')}`
  const formattedCalendarDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(clockNow)
  const renderHomeGrid = (pageIndex: number) => {
    const isActivePage = pageIndex === activeHomePage
    const scale = desktopEditOpen ? 0.9 : isActivePage ? pinchScale : 1
    const transformOrigin = `${pinchScreenOrigin.current.x}px ${pinchScreenOrigin.current.y}px`
    const style = scale < 1 ? { transform: `translateY(-5px) scale(${scale})`, transformOrigin } : undefined
    return <div ref={isActivePage ? homeGridRef : null} className="launcher-grid" style={style}>
      {homePages[pageIndex].map((id) => <div className="launcher-drop-slot" key={id} data-drop-zone="home" data-page-index={pageIndex} data-app-id={id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); moveApp('home', id, pageIndex) }}>{renderApp(id, 'home')}</div>)}
    </div>
  }

  return <div ref={homePhoneRef} className="phone home-phone" data-status-bar-color={wallpaperStatusBarColor} data-status-bar-transparent="true" data-wallpaper-text-tone={wallpaperTextTone} data-app-labels={showAppLabels ? 'shown' : 'hidden'} data-desktop-edit={desktopEditOpen ? 'true' : 'false'} data-home-pinching={pinchScale < 1 ? 'true' : 'false'} onPointerDown={handleHomePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerCancel}>
    <div className="home-wallpaper-layer" aria-hidden="true" style={{ backgroundImage: `url("${wallpaperSource}")`, filter: wallpaperFilter, transform: wallpaperEffect === 'soft' ? 'scale(1.04)' : undefined }}/>
    <section className="launcher-screen" data-drop-zone="home" data-page-index={activeHomePage}>
      {editing && <button className="launcher-done" onClick={finishEditing}>完成</button>}
      {homeWidget && <div className={'launcher-widget launcher-widget-' + homeWidget}>{homeWidget === 'clock' ? <><strong>{formattedClock}</strong><span>{formattedCalendarDate}</span></> : <><CalendarDays size={20}/><strong>{formattedCalendarDate}</strong></>}</div>}
      <div className="launcher-pages-viewport">
        <div className={`launcher-pages-track${pageSwipeOffset !== 0 ? ' is-swiping' : ''}`} style={{ transform: `translateX(calc(${-activeHomePage * 100}% ${pageSwipeOffset < 0 ? '-' : '+'} ${Math.abs(pageSwipeOffset)}px))` }}>
          {homePages.map((_, pageIndex) => <div className="launcher-page-panel" key={pageIndex} data-active={pageIndex === activeHomePage ? 'true' : 'false'} data-drop-zone="home" data-page-index={pageIndex}>
            {renderHomeGrid(pageIndex)}
          </div>)}
        </div>
      </div>
      <div className="launcher-spacer" onClick={() => editing && finishEditing()}/>
      {!desktopEditOpen && pinchScale >= 1 && populatedHomePageIndices.length > 0 && <div className="launcher-page-dots launcher-home-page-dots" aria-label="桌面页面">{populatedHomePageIndices.map((pageIndex, dotIndex) => <button type="button" key={pageIndex} className={activeHomePage === pageIndex ? 'active' : ''} aria-label={`第 ${dotIndex + 1} 页`} onClick={() => setActiveHomePage(pageIndex)}/>)}</div>}
      <div className="launcher-dock" data-drop-zone="dock" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); moveApp('dock') }}>
        <div className="launcher-dock-glass" aria-hidden="true" style={{ backgroundImage: `url("${wallpaperSource}")` }}/>
        {dockApps.map((id) => <div className="dock-drop-slot" key={id} data-drop-zone="dock" data-app-id={id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); moveApp('dock', id) }}>{renderApp(id, 'dock')}</div>)}
      </div>
      {(desktopEditOpen || pinchScale < 1) && <div className="launcher-edit-shade" aria-hidden="true"/>}
    {draggedApp && dragPreview && editing && <div className="launcher-drag-preview" style={{ left: dragPreview.x, top: dragPreview.y }} aria-hidden="true"><span className={`launcher-icon ${apps.find((item) => item.id === draggedApp)?.className}`}>{draggedApp === 'wechat' ? <img className="chat-app-image" src={wechatIcon} alt=""/> : draggedApp === 'phone' ? <img className="launcher-phone-image" src={phoneIcon} alt=""/> : (() => { const definition = apps.find((item) => item.id === draggedApp)!; const PreviewIcon = definition.icon; return definition.image ? <img className="launcher-app-image" src={definition.image} alt=""/> : <PreviewIcon size={26}/> })()}</span><span>{apps.find((item) => item.id === draggedApp)?.name}</span></div>}
      {desktopEditOpen && <section className="launcher-edit-overlay" aria-label="桌面编辑">
      <header className="launcher-edit-header"><button type="button" onClick={finishDesktopEditing}>完成</button></header>
      {!activeLauncherTool ? <>
        <div className="launcher-page-dots" aria-label="桌面页面">{populatedHomePageIndices.map((pageIndex, dotIndex) => <button type="button" key={pageIndex} className={activeHomePage === pageIndex ? 'active' : ''} aria-label={`第 ${dotIndex + 1} 页`} onClick={() => setActiveHomePage(pageIndex)}/>)}</div>
        <nav className="launcher-edit-toolbar" aria-label="桌面编辑功能">
          <button type="button" onClick={() => { setDesktopEditOpen(false); onOpenWallpaperSettings() }}><i><Image size={22}/></i><span>壁纸</span></button>
          <button type="button" onClick={() => setActiveLauncherTool('effects')}><i><Sparkles size={22}/></i><span>壁纸效果</span></button>
          <button type="button" onClick={() => setActiveLauncherTool('widgets')}><i><LayoutGrid size={22}/></i><span>小部件</span></button>
          <button type="button" onClick={() => setActiveLauncherTool('settings')}><i><Settings size={22}/></i><span>桌面设置</span></button>
        </nav>
      </> : <section className="launcher-tool-page" aria-label={activeLauncherTool === 'effects' ? '壁纸效果' : activeLauncherTool === 'widgets' ? '小部件' : '桌面设置'}>
        <header><button type="button" onClick={() => setActiveLauncherTool(null)} aria-label="返回">‹</button><strong>{activeLauncherTool === 'effects' ? '壁纸效果' : activeLauncherTool === 'widgets' ? '小部件' : '桌面设置'}</strong><span/></header>
        {activeLauncherTool === 'effects' && <div className="launcher-effect-options">{([{ id: 'none', name: '原图' }, { id: 'soft', name: '柔和' }, { id: 'dim', name: '调暗' }, { id: 'vivid', name: '鲜明' }] as const).map(({ id, name }) => <button type="button" key={id} className={wallpaperEffect === id ? 'selected' : ''} onClick={() => setEffect(id)}>{name}{wallpaperEffect === id && <Check size={15}/>}</button>)}</div>}
        {activeLauncherTool === 'widgets' && <div className="launcher-widget-options"><button type="button" className={homeWidget === 'clock' ? 'selected' : ''} onClick={() => chooseWidget(homeWidget === 'clock' ? null : 'clock')}><Clock3 size={21}/><span><strong>时钟</strong><small>显示本地时间和日期</small></span>{homeWidget === 'clock' && <Check size={16}/>}</button><button type="button" className={homeWidget === 'calendar' ? 'selected' : ''} onClick={() => chooseWidget(homeWidget === 'calendar' ? null : 'calendar')}><CalendarDays size={21}/><span><strong>日期</strong><small>显示星期和日期</small></span>{homeWidget === 'calendar' && <Check size={16}/>}</button></div>}
        {activeLauncherTool === 'settings' && <div className="launcher-settings-options"><button type="button" onClick={() => changeLabels(!showAppLabels)}><span>显示应用名称</span><i className={showAppLabels ? 'on' : ''}/></button><button type="button" onClick={() => changeLayoutLock(!layoutLocked)}><span>锁定桌面布局</span><i className={layoutLocked ? 'on' : ''}/></button></div>}
      </section>}
    </section>}
    </section>
  </div>
}
