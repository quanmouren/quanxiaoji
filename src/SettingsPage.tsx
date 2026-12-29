import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, ImagePlus, Search, Trash2, Plus, Pencil, X } from 'lucide-react'
import './SettingsPage.css'
import UserAvatar from './UserAvatar'
import { getProfileWechatId } from './profileSettings'
import { clearApiConsoleEntries, getApiConsoleEntries, type ApiConsoleEntry } from './apiConsole'
import { ACTIVE_ERROR_NOTIFICATION_SOUND_KEY, ACTIVE_NOTIFICATION_SOUND_KEY, deleteNotificationSound, loadNotificationSounds, playNotificationSound, playSystemNotificationSound, saveNotificationSound, type NotificationSound } from './notificationSounds'
import { clearHomeWallpaper, deleteWallpaperHistoryEntry, HOME_WALLPAPER_CHANGED_EVENT, HOME_WALLPAPER_URL_KEY, loadHomeWallpaper, loadWallpaperHistory, recordWallpaperHistory, saveHomeWallpaper, type WallpaperHistoryEntry } from './homeWallpaper'
import defaultWallpaper from './assets/wallpaper.jpeg'
import DeviceSettingsPage from './DeviceSettingsPage'
import { createAccount, deleteAccount, getAccountPersona, getActiveAccount, listAccounts, setAccountPersona, switchAccount, updateAccount, type AppAccount } from './accountStore'

type SettingsSection = 'main' | 'api' | 'font' | 'console' | 'notifications' | 'personalization' | 'device' | 'accounts'
type SettingsPageProps = { onBackHome: () => void; initialSection?: 'main' | 'personalization' }
type ApiConfig = { apiUrl: string; apiKey: string; model: string; temperature: number }
type EmbeddingConfig = { embeddingApiUrl: string; embeddingApiKey: string; embeddingModel: string }
type ApiPreset = ApiConfig & { name: string }
const fontOptions = [
  { label: '手机默认字体', family: 'system' },
  { label: 'PingFang Regular', family: 'PingFang Regular' },
  { label: 'PingFang ExtraLight', family: 'PingFang ExtraLight' },
  { label: 'PingFang Light', family: 'PingFang Light' },
  { label: 'PingFang Medium', family: 'PingFang Medium' },
  { label: 'PingFang Bold', family: 'PingFang Bold' },
  { label: 'PingFang Heavy', family: 'PingFang Heavy' },
  { label: '旧信封', family: '九心风' },
]
const CONFIG_KEY = 'mira-api-config'
const PRESETS_KEY = 'mira-api-presets'
const EMBEDDING_CONFIG_KEY = 'mira-embedding-config'
const emptyConfig: ApiConfig = { apiUrl: '', apiKey: '', model: '', temperature: 0.7 }
const emptyEmbeddingConfig: EmbeddingConfig = { embeddingApiUrl: '', embeddingApiKey: '', embeddingModel: '' }

function readConfig(): ApiConfig {
  try { return { ...emptyConfig, ...JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}') } } catch { return emptyConfig }
}
function readPresets(): ApiPreset[] {
  try { return JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '[]') as ApiPreset[] } catch { return [] }
}
function readEmbeddingConfig(): EmbeddingConfig {
  try { return { ...emptyEmbeddingConfig, ...JSON.parse(localStorage.getItem(EMBEDDING_CONFIG_KEY) ?? '{}') } } catch { return emptyEmbeddingConfig }
}
function apiEndpoint(address: string, path: string) {
  const base = address.trim().replace(/\/+$/, '')
  if (!base) return ''
  return `${base.endsWith('/v1') ? base : `${base}/v1`}/${path}`
}

export default function SettingsPage({ onBackHome, initialSection = 'main' }: SettingsPageProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection)
  const [selectedFont, setSelectedFont] = useState(() => localStorage.getItem('mira-app-font') ?? 'system')
  const [config, setConfig] = useState<ApiConfig>(readConfig)
  const [embeddingConfig, setEmbeddingConfig] = useState<EmbeddingConfig>(readEmbeddingConfig)
  const [models, setModels] = useState<string[]>([])
  const [modelsLoaded, setModelsLoaded] = useState(false)
  const [modelFetchSuccess, setModelFetchSuccess] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [presets, setPresets] = useState<ApiPreset[]>(readPresets)
  const [selectedPreset, setSelectedPreset] = useState('')
  const [consoleEntries, setConsoleEntries] = useState<ApiConsoleEntry[]>(getApiConsoleEntries)
  const [notificationSounds, setNotificationSounds] = useState<NotificationSound[]>([])
  const [activeSoundId, setActiveSoundId] = useState(() => localStorage.getItem(ACTIVE_NOTIFICATION_SOUND_KEY) ?? '')
  const [activeErrorSoundId, setActiveErrorSoundId] = useState(() => localStorage.getItem(ACTIVE_ERROR_NOTIFICATION_SOUND_KEY) ?? '')
  const [soundSource, setSoundSource] = useState<'url' | 'file'>('url')
  const [soundName, setSoundName] = useState('')
  const [soundUrl, setSoundUrl] = useState('')
  const [soundFile, setSoundFile] = useState<File | null>(null)
  const [soundError, setSoundError] = useState('')
  const wallpaperFileInput = useRef<HTMLInputElement>(null)
  const selectedLocalWallpaperPreviewUrl = useRef('')
  const [wallpaperUrl, setWallpaperUrl] = useState(() => localStorage.getItem(HOME_WALLPAPER_URL_KEY) ?? '')
  const [wallpaperFile, setWallpaperFile] = useState<File | null>(null)
  const [wallpaperFilePreview, setWallpaperFilePreview] = useState('')
  const [savedLocalWallpaperPreview, setSavedLocalWallpaperPreview] = useState('')
  const [wallpaperNotice, setWallpaperNotice] = useState('')
  const [wallpaperError, setWallpaperError] = useState('')
  const [wallpaperHistory, setWallpaperHistory] = useState<WallpaperHistoryEntry[]>([])
  const [wallpaperHistoryLoaded, setWallpaperHistoryLoaded] = useState(false)
  const [wallpaperHistoryPreviews, setWallpaperHistoryPreviews] = useState<Record<string, string>>({})
  const [accounts, setAccounts] = useState<AppAccount[]>(listAccounts)
  const [activeAccountId, setActiveAccountId] = useState(() => getActiveAccount().id)
  const [accountDialog, setAccountDialog] = useState<{ mode: 'create' } | { mode: 'edit'; account: AppAccount } | null>(null)
  const [accountDraftName, setAccountDraftName] = useState('')
  const [accountDraftAvatar, setAccountDraftAvatar] = useState('')
  const [accountDraftPersona, setAccountDraftPersona] = useState('')
  const [accountDialogError, setAccountDialogError] = useState('')
  const accountAvatarInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handleAndroidBack = (event: Event) => {
      if (section === 'main') return
      event.preventDefault()
      setSection('main')
    }
    window.addEventListener('miru-android-back', handleAndroidBack)
    return () => window.removeEventListener('miru-android-back', handleAndroidBack)
  }, [section])

  useEffect(() => {
    if (section !== 'personalization') return
    let objectUrl = ''
    let mounted = true
    void loadHomeWallpaper().then((image) => {
      if (!mounted || !image) return
      objectUrl = URL.createObjectURL(image)
      setSavedLocalWallpaperPreview(objectUrl)
    }).catch(() => {})
    return () => {
      mounted = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      if (selectedLocalWallpaperPreviewUrl.current) {
        URL.revokeObjectURL(selectedLocalWallpaperPreviewUrl.current)
        selectedLocalWallpaperPreviewUrl.current = ''
      }
      setSavedLocalWallpaperPreview('')
    }
  }, [section])

  useEffect(() => {
    if (section !== 'personalization') return
    let mounted = true
    setWallpaperHistoryLoaded(false)
    void loadWallpaperHistory().then((history) => {
      if (mounted) setWallpaperHistory(history)
    }).catch(() => {
      if (mounted) setWallpaperError('无法读取历史壁纸')
    }).finally(() => {
      if (mounted) setWallpaperHistoryLoaded(true)
    })
    return () => { mounted = false }
  }, [section])

  useEffect(() => {
    const previews: Record<string, string> = {}
    for (const entry of wallpaperHistory) {
      if (entry.kind === 'local' && entry.image) previews[entry.id] = URL.createObjectURL(entry.image)
    }
    setWallpaperHistoryPreviews(previews)
    return () => Object.values(previews).forEach((url) => URL.revokeObjectURL(url))
  }, [wallpaperHistory])

  useEffect(() => {
    if (!wallpaperFile) { setWallpaperFilePreview(''); return }
    const objectUrl = URL.createObjectURL(wallpaperFile)
    setWallpaperFilePreview(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [wallpaperFile])

  useEffect(() => {
    if (section !== 'console') return
    const refresh = () => setConsoleEntries(getApiConsoleEntries())
    window.addEventListener('mira-api-console-updated', refresh)
    window.addEventListener('storage', refresh)
    refresh()
    return () => {
      window.removeEventListener('mira-api-console-updated', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [section])

  useEffect(() => {
    if (section !== 'notifications') return
    let mounted = true
    void loadNotificationSounds().then((sounds) => { if (mounted) setNotificationSounds(sounds) }).catch(() => { if (mounted) setSoundError('无法读取提示音选项') })
    return () => { mounted = false }
  }, [section])

  const updateConfig = <K extends keyof ApiConfig>(key: K, value: ApiConfig[K]) => setConfig((current) => ({ ...current, [key]: value }))
  const saveConfig = () => {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
    localStorage.setItem(EMBEDDING_CONFIG_KEY, JSON.stringify(embeddingConfig))
    window.alert('配置已保存')
  }
  const updateEmbeddingConfig = <K extends keyof EmbeddingConfig>(key: K, value: EmbeddingConfig[K]) => setEmbeddingConfig((current) => ({ ...current, [key]: value }))
  const fetchModels = async () => {
    setModelFetchSuccess(false)
    try {
      const response = await fetch(apiEndpoint(config.apiUrl, 'models'), {
        headers: config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json() as { data?: Array<{ id?: string }> }
      const modelIds = (data.data ?? []).map((model) => model.id).filter((id): id is string => Boolean(id))
      if (!modelIds.length) throw new Error('No models returned')
      setModels(modelIds)
      setModelsLoaded(true)
      if (!modelIds.includes(config.model)) updateConfig('model', modelIds[0])
      setModelFetchSuccess(true)
      window.setTimeout(() => setModelFetchSuccess(false), 2600)
    } catch {
      window.alert('模型列表获取失败，请检查API地址和密钥')
    }
  }
  const savePreset = () => {
    const name = presetName.trim()
    if (!name) { window.alert('请先填写预设名称'); return }
    const next = [...presets.filter((preset) => preset.name !== name), { ...config, name }]
    setPresets(next)
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next))
    setSelectedPreset(name)
    window.alert('预设已保存')
  }
  const loadPreset = (name: string) => {
    setSelectedPreset(name)
    const preset = presets.find((item) => item.name === name)
    if (!preset) return
    setConfig({ apiUrl: preset.apiUrl, apiKey: preset.apiKey, model: preset.model, temperature: preset.temperature })
    setPresetName(preset.name)
  }
  const deletePreset = () => {
    if (!selectedPreset) return
    const next = presets.filter((preset) => preset.name !== selectedPreset)
    setPresets(next)
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next))
    setSelectedPreset('')
    setPresetName('')
  }
  const selectFont = (font: string) => {
    setSelectedFont(font)
    localStorage.setItem('mira-app-font', font)
    document.documentElement.style.setProperty('--app-font-family', font === 'system' ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' : `"${font}"`)
  }
  const notifyWallpaperChanged = () => window.dispatchEvent(new Event(HOME_WALLPAPER_CHANGED_EVENT))
  const showSelectedLocalWallpaperPreview = (image: Blob | null) => {
    if (selectedLocalWallpaperPreviewUrl.current) URL.revokeObjectURL(selectedLocalWallpaperPreviewUrl.current)
    selectedLocalWallpaperPreviewUrl.current = image ? URL.createObjectURL(image) : ''
    setSavedLocalWallpaperPreview(selectedLocalWallpaperPreviewUrl.current)
  }
  const addWallpaperHistory = async (entry: Omit<WallpaperHistoryEntry, 'id' | 'updatedAt'>) => {
    const history = await recordWallpaperHistory(entry)
    setWallpaperHistory(history)
  }
  const applyWallpaperUrl = async () => {
    let url: URL
    try {
      url = new URL(wallpaperUrl.trim())
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('invalid protocol')
    } catch {
      setWallpaperError('请输入有效的 http 或 https 图片链接')
      setWallpaperNotice('')
      return
    }
    try {
      await clearHomeWallpaper()
      localStorage.setItem(HOME_WALLPAPER_URL_KEY, url.toString())
      await addWallpaperHistory({ kind: 'url', url: url.toString() })
      setWallpaperUrl(url.toString())
      setWallpaperFile(null)
      showSelectedLocalWallpaperPreview(null)
      setWallpaperError('')
      setWallpaperNotice('壁纸已应用到手机桌面')
      notifyWallpaperChanged()
    } catch {
      setWallpaperError('应用壁纸失败，请检查存储空间后重试')
      setWallpaperNotice('')
    }
  }
  const applyLocalWallpaper = async () => {
    if (!wallpaperFile) { setWallpaperError('请先选择一张本地图片'); return }
    try {
      await saveHomeWallpaper(wallpaperFile)
      await addWallpaperHistory({ kind: 'local', image: wallpaperFile })
      localStorage.removeItem(HOME_WALLPAPER_URL_KEY)
      setWallpaperUrl('')
      showSelectedLocalWallpaperPreview(null)
      setWallpaperError('')
      setWallpaperNotice('本地图片已应用到手机桌面')
      notifyWallpaperChanged()
    } catch {
      setWallpaperError('图片保存失败，请选择较小的图片或检查设备存储空间')
      setWallpaperNotice('')
    }
  }
  const restoreDefaultWallpaper = async () => {
    try {
      await clearHomeWallpaper()
      localStorage.removeItem(HOME_WALLPAPER_URL_KEY)
      await addWallpaperHistory({ kind: 'default' })
      setWallpaperUrl('')
      setWallpaperFile(null)
      showSelectedLocalWallpaperPreview(null)
      setWallpaperError('')
      setWallpaperNotice('已恢复默认壁纸')
      notifyWallpaperChanged()
    } catch {
      setWallpaperError('恢复默认壁纸失败，请重试')
      setWallpaperNotice('')
    }
  }
  const applyHistoryWallpaper = async (entry: WallpaperHistoryEntry) => {
    try {
      if (entry.kind === 'url' && entry.url) {
        await clearHomeWallpaper()
        localStorage.setItem(HOME_WALLPAPER_URL_KEY, entry.url)
        setWallpaperUrl(entry.url)
        showSelectedLocalWallpaperPreview(null)
        setWallpaperNotice('已恢复这张网络壁纸')
      } else if (entry.kind === 'local' && entry.image) {
        await saveHomeWallpaper(entry.image)
        localStorage.removeItem(HOME_WALLPAPER_URL_KEY)
        setWallpaperUrl('')
        showSelectedLocalWallpaperPreview(entry.image)
        setWallpaperNotice('已恢复这张本地壁纸')
      } else {
        await clearHomeWallpaper()
        localStorage.removeItem(HOME_WALLPAPER_URL_KEY)
        setWallpaperUrl('')
        showSelectedLocalWallpaperPreview(null)
        setWallpaperNotice('已恢复默认壁纸')
      }
      setWallpaperFile(null)
      setWallpaperError('')
      await addWallpaperHistory(entry.kind === 'url' && entry.url
        ? { kind: 'url', url: entry.url }
        : entry.kind === 'local' && entry.image
          ? { kind: 'local', image: entry.image }
          : { kind: 'default' })
      notifyWallpaperChanged()
    } catch {
      setWallpaperError('更换历史壁纸失败，请稍后重试')
      setWallpaperNotice('')
    }
  }
  const removeWallpaperHistoryEntry = async (id: string) => {
    try {
      setWallpaperHistory(await deleteWallpaperHistoryEntry(id))
    } catch {
      setWallpaperError('删除历史壁纸失败，请重试')
    }
  }
  const chooseActiveSound = (id: string) => {
    setActiveSoundId(id)
    if (id) localStorage.setItem(ACTIVE_NOTIFICATION_SOUND_KEY, id)
    else localStorage.removeItem(ACTIVE_NOTIFICATION_SOUND_KEY)
  }
  const chooseActiveErrorSound = (id: string) => {
    setActiveErrorSoundId(id)
    if (id) localStorage.setItem(ACTIVE_ERROR_NOTIFICATION_SOUND_KEY, id)
    else localStorage.removeItem(ACTIVE_ERROR_NOTIFICATION_SOUND_KEY)
  }
  const saveSoundOption = async () => {
    const name = soundName.trim()
    if (!name) { setSoundError('请为提示音填写一个名称'); return }
    let sound: NotificationSound
    if (soundSource === 'file') {
      if (!soundFile) { setSoundError('请先选择一个本地音频文件'); return }
      sound = { id: globalThis.crypto?.randomUUID?.() ?? `sound-${Date.now()}`, name, source: 'file', blob: soundFile, fileName: soundFile.name }
    } else {
      try {
        const url = new URL(soundUrl.trim())
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('invalid protocol')
        sound = { id: globalThis.crypto?.randomUUID?.() ?? `sound-${Date.now()}`, name, source: 'url', url: url.toString() }
      } catch {
        setSoundError('请输入有效的 http 或 https 音频地址')
        return
      }
    }
    try {
      await saveNotificationSound(sound)
      setNotificationSounds(await loadNotificationSounds())
      setSoundName('')
      setSoundUrl('')
      setSoundFile(null)
      setSoundError('')
    } catch {
      setSoundError('提示音保存失败，请重试')
    }
  }
  const removeSoundOption = async (sound: NotificationSound) => {
    if (!window.confirm(`删除提示音“${sound.name}”？`)) return
    try {
      await deleteNotificationSound(sound.id)
      const next = await loadNotificationSounds()
      setNotificationSounds(next)
      if (activeSoundId === sound.id) chooseActiveSound('')
      if (activeErrorSoundId === sound.id) chooseActiveErrorSound('')
    } catch {
      setSoundError('删除提示音失败，请重试')
    }
  }

  const refreshAccounts = () => { setAccounts(listAccounts()); setActiveAccountId(getActiveAccount().id) }
  const openCreateAccount = () => {
    setAccountDraftName('')
    setAccountDraftAvatar('')
    setAccountDraftPersona('')
    setAccountDialogError('')
    setAccountDialog({ mode: 'create' })
  }
  const openEditAccount = (account: AppAccount) => {
    setAccountDraftName(account.name)
    setAccountDraftAvatar(account.avatar)
    setAccountDraftPersona(getAccountPersona(account.id))
    setAccountDialogError('')
    setAccountDialog({ mode: 'edit', account })
  }
  const chooseAccountAvatar = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAccountDraftAvatar(reader.result)
        setAccountDialogError('')
      }
    }
    reader.readAsDataURL(file)
  }
  const saveAccountDraft = () => {
    const name = accountDraftName.trim()
    if (!name) { setAccountDialogError('请输入账号名字'); return }
    if (!accountDraftAvatar) { setAccountDialogError('请选择账号头像'); return }
    try {
      if (accountDialog?.mode === 'create') {
        createAccount(name, accountDraftAvatar, accountDraftPersona.trim())
      } else if (accountDialog?.mode === 'edit') {
        updateAccount(accountDialog.account.id, { name, avatar: accountDraftAvatar })
        setAccountPersona(accountDialog.account.id, accountDraftPersona.trim())
      } else return
      refreshAccounts()
      setAccountDialog(null)
    } catch (error) {
      setAccountDialogError(error instanceof Error ? error.message : '账号保存失败，请重试')
    }
  }
  const activateAccount = (account: AppAccount) => {
    updateAccount(account.id, { loggedIn: true })
    switchAccount(account.id)
    window.location.reload()
  }
  const toggleAccountLogin = (account: AppAccount) => {
    if (!account.loggedIn) { activateAccount(account); return }
    if (!window.confirm(`退出账号“${account.name}”？`)) return
    updateAccount(account.id, { loggedIn: false })
    const next = accounts.find((item) => item.id !== account.id && item.loggedIn)
    if (account.id === activeAccountId && next) {
      switchAccount(next.id)
      window.location.reload()
    } else refreshAccounts()
  }
  const removeAccount = async (account: AppAccount) => {
    if (accounts.length <= 1) { window.alert('至少保留一个账号'); return }
    if (!window.confirm(`确定删除账号“${account.name}”吗？该账号的联系人、聊天记录和其他专属数据会被删除；微信读书共享世界书会保留。`)) return
    try {
      const nextActive = await deleteAccount(account.id)
      refreshAccounts()
      if (activeAccountId === account.id && nextActive) window.location.reload()
    } catch (error) { window.alert(error instanceof Error ? error.message : '删除账号失败') }
  }

  if (section !== 'main') {
    if (section === 'device') return <DeviceSettingsPage onBack={() => setSection('main')}/>
    if (section === 'accounts') return <main className="app-shell"><div className="phone settings-phone" data-status-bar-color="#f2f2f7">
      <header className="settings-subheader"><button onClick={() => setSection('main')} aria-label="返回设置"><ArrowLeft size={21}/></button><strong>账号管理</strong></header>
      <section className="settings-subcontent account-management-content">
        <p className="account-management-note">每个账号拥有独立的微信联系人、聊天和角色数据。微信读书共享世界书在所有账号间共用。</p>
        {accounts.map((account) => <article className={'account-card' + (account.id === activeAccountId ? ' active' : '')} key={account.id}>
          <span className="account-avatar-button" aria-label={`${account.name}头像`}>{account.avatar ? <img src={account.avatar} alt=""/> : <span>{account.name.slice(0, 1)}</span>}</span>
          <div className="account-card-info"><strong>{account.name}{account.id === activeAccountId && <small>当前账号</small>}</strong><span>{account.loggedIn ? '已登录' : '未登录'}</span></div>
          <div className="account-card-actions"><button type="button" aria-label="编辑账号" onClick={() => openEditAccount(account)}><Pencil size={16}/></button>{account.id !== activeAccountId && <button type="button" onClick={() => activateAccount(account)}>切换</button>}<button type="button" className="account-login-button" onClick={() => toggleAccountLogin(account)}>{account.loggedIn ? '退出' : '登录'}</button><button type="button" className="account-delete-button" aria-label={`删除${account.name}`} onClick={() => { void removeAccount(account) }}><Trash2 size={16}/></button></div>
        </article>)}
        <button type="button" className="account-create-button" onClick={openCreateAccount}><Plus size={18}/>创建账号</button>
        {accountDialog && <div className="account-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setAccountDialog(null) }}><section className="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-dialog-title">
          <header><strong id="account-dialog-title">{accountDialog.mode === 'create' ? '创建账号' : '编辑账号'}</strong><button type="button" aria-label="关闭" onClick={() => setAccountDialog(null)}><X size={18}/></button></header>
          <div className="account-dialog-body">
            <input ref={accountAvatarInput} className="account-avatar-input" type="file" accept="image/*" onChange={(event) => { chooseAccountAvatar(event.target.files?.[0]); event.currentTarget.value = '' }}/>
            <button type="button" className="account-dialog-avatar" onClick={() => accountAvatarInput.current?.click()} aria-label="选择账号头像">{accountDraftAvatar ? <img src={accountDraftAvatar} alt="账号头像预览"/> : <span>选择头像</span>}<small>更换头像</small></button>
            <label>名字<input autoFocus value={accountDraftName} onChange={(event) => { setAccountDraftName(event.target.value); setAccountDialogError('') }} placeholder="请输入账号名字" maxLength={40}/></label>
            <label>人设（可选）<textarea value={accountDraftPersona} onChange={(event) => setAccountDraftPersona(event.target.value)} placeholder="填写账号的人设或用户背景，角色卡对话时会作为基础信息提供给 AI" rows={5}/></label>
            {accountDialogError && <p className="account-dialog-error" role="alert">{accountDialogError}</p>}
          </div>
          <footer><button type="button" className="account-dialog-cancel" onClick={() => setAccountDialog(null)}>取消</button><button type="button" className="account-dialog-save" disabled={!accountDraftName.trim() || !accountDraftAvatar} onClick={saveAccountDraft}>保存</button></footer>
        </section></div>}
      </section>
    </div></main>
    const isApi = section === 'api'
    const isConsole = section === 'console'
    const isNotifications = section === 'notifications'
    return <main className="app-shell"><div className="phone settings-phone" data-status-bar-color="#f7f7f8">
      <header className="settings-subheader"><button onClick={() => setSection('main')} aria-label="返回设置"><ArrowLeft size={21}/></button><strong>{isApi ? 'API 配置' : isConsole ? '控制台' : isNotifications ? '通知' : section === 'personalization' ? '系统个性化' : '字体设置'}</strong></header>
      {isApi ? <section className="settings-subcontent api-settings-content">
        <label>API 地址<input value={config.apiUrl} onChange={(event) => updateConfig('apiUrl', event.target.value)} placeholder="请输入 API 地址"/></label>
        <label>API Key<input type="password" value={config.apiKey} onChange={(event) => updateConfig('apiKey', event.target.value)} placeholder="请输入 API Key"/></label>
        <div className="vector-memory-api-settings"><strong>向量记忆 Embedding 设置</strong><p>填写兼容 OpenAI Embeddings 的接口。可与聊天 API 使用不同服务商。</p>
          <label>Embedding API 地址<input value={embeddingConfig.embeddingApiUrl} onChange={(event) => updateEmbeddingConfig('embeddingApiUrl', event.target.value)} placeholder="https://api.example.com/v1"/></label>
          <label>Embedding API Key<input type="password" value={embeddingConfig.embeddingApiKey} onChange={(event) => updateEmbeddingConfig('embeddingApiKey', event.target.value)} placeholder="可选；留空时不发送密钥"/></label>
          <label>Embedding 模型名称<input value={embeddingConfig.embeddingModel} onChange={(event) => updateEmbeddingConfig('embeddingModel', event.target.value)} placeholder="例如 text-embedding-3-small"/></label>
        </div>
        <label>模型名称<div className="model-select-row">{modelsLoaded ? <select value={config.model} onChange={(event) => updateConfig('model', event.target.value)}>{models.map((model) => <option key={model} value={model}>{model}</option>)}</select> : <input value={config.model} onChange={(event) => updateConfig('model', event.target.value)} placeholder="请填写模型名称或拉取模型列表"/>}<button type="button" className="fetch-models-button" onClick={fetchModels}>拉取模型列表</button></div>{modelFetchSuccess && <span className="model-fetch-success" role="status">模型列表获取成功</span>}</label>
        <div className="temperature-setting"><div className="temperature-heading"><strong>模型温度</strong><output>{config.temperature.toFixed(1)}</output></div><input type="range" min="0" max="2" step="0.1" value={config.temperature} onChange={(event) => updateConfig('temperature', Number(event.target.value))}/><p>数值越小回答越严谨，数值越大越有创造性</p></div>
        <label>预设名称<input value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="为这套配置命名"/></label>
        <div className="preset-controls"><button type="button" onClick={savePreset}>保存预设</button><select aria-label="加载预设" value={selectedPreset} onChange={(event) => loadPreset(event.target.value)}><option value="">加载预设</option>{presets.map((preset) => <option key={preset.name} value={preset.name}>{preset.name}</option>)}</select><button type="button" className="delete-preset-button" onClick={deletePreset} disabled={!selectedPreset}>删除预设</button></div>
        <button className="settings-save-button" onClick={saveConfig}>保存</button>
      </section> : isConsole ? <section className="settings-subcontent api-console-content">
        <div className="api-console-toolbar"><span>最近 {consoleEntries.length} 次 API 调用</span><button type="button" onClick={() => { clearApiConsoleEntries(); setConsoleEntries([]) }} disabled={!consoleEntries.length}>清空记录</button></div>
        {consoleEntries.length ? <div className="api-console-list">{consoleEntries.map((entry) => <details className={`api-console-entry ${entry.status}`} key={entry.id}>
          <summary><span className="api-console-status">{entry.status === 'pending' ? '进行中' : entry.status === 'error' ? '报错' : '完成'}</span><strong>{entry.action}</strong><small>{entry.model}</small><time>{new Date(entry.timestamp).toLocaleString()}</time></summary>
          <div className="api-console-details"><div><strong>请求地址</strong><code>{entry.endpoint}</code></div><div><strong>调用模型</strong><code>{entry.model}</code></div><div><strong>本次 Token 用量</strong><code>{entry.tokenUsage ? `输入 ${entry.tokenUsage.promptTokens ?? '—'} · 输出 ${entry.tokenUsage.completionTokens ?? '—'} · 总计 ${entry.tokenUsage.totalTokens ?? '—'}` : entry.status === 'pending' ? '等待 API 返回用量' : 'API 未返回用量信息'}</code></div><div><strong>发送指令与上下文</strong>{entry.requestMessages.map((message, index) => <pre key={`${entry.id}-request-${index}`}><b>{message.role === 'system' ? '系统指令' : message.role === 'user' ? '用户消息' : 'AI 草稿'}</b>{'\n'}{message.content}</pre>)}</div>{entry.response && <div><strong>AI 回复</strong><pre>{entry.response}</pre></div>}{entry.error && <div className="api-console-error"><strong>错误{entry.httpStatus ? `（HTTP ${entry.httpStatus}）` : ''}</strong><pre>{entry.error}</pre></div>}</div>
        </details>)}</div> : <div className="api-console-empty">还没有 API 调用记录</div>}
      </section> : isNotifications ? <section className="settings-subcontent notification-settings-content">
        <div className="notification-sound-editor"><strong>AI 回复提示音</strong><p>AI 回复完成后播放一次已启用的提示音。</p>
          <label>提示音名称<input value={soundName} onChange={(event) => { setSoundName(event.target.value); setSoundError('') }} placeholder="例如：清脆提示音" maxLength={40}/></label>
          <div className="notification-source-tabs"><button type="button" className={soundSource === 'url' ? 'active' : ''} onClick={() => setSoundSource('url')}>音频 URL</button><button type="button" className={soundSource === 'file' ? 'active' : ''} onClick={() => setSoundSource('file')}>本地文件</button></div>
          {soundSource === 'url' ? <label>音频地址<input type="url" value={soundUrl} onChange={(event) => { setSoundUrl(event.target.value); setSoundError('') }} placeholder="https://example.com/notification.mp3"/></label> : <label>选择音频文件<input className="notification-file-input" type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac" onChange={(event) => { setSoundFile(event.target.files?.[0] ?? null); setSoundError('') }}/>{soundFile && <small className="notification-file-name">{soundFile.name}</small>}</label>}
          {soundError && <p className="notification-sound-error" role="alert">{soundError}</p>}
          <div className="notification-editor-actions"><button type="button" onClick={() => { if (soundSource === 'file' && soundFile) playNotificationSound({ id: 'preview', name: soundName || soundFile.name, source: 'file', blob: soundFile }); else if (soundSource === 'url' && soundUrl.trim()) playNotificationSound({ id: 'preview', name: soundName || '试听', source: 'url', url: soundUrl.trim() }); else setSoundError(soundSource === 'file' ? '请先选择音频文件' : '请先填写音频地址') }}>试听</button><button type="button" className="notification-save-button" onClick={() => { void saveSoundOption() }}>保存为选项</button></div>
        </div>
        <div className="notification-sound-list"><header><strong>已保存的提示音</strong><button type="button" className={activeSoundId ? '' : 'selected'} onClick={() => chooseActiveSound('')}>{activeSoundId ? '关闭提示音' : '当前关闭'}</button></header>
          {notificationSounds.length ? notificationSounds.map((sound) => <div className={'notification-sound-option' + (activeSoundId === sound.id ? ' active' : '')} key={sound.id}><span className="notification-sound-option-copy"><strong>{sound.name}</strong><small>{sound.source === 'url' ? sound.url : sound.fileName || '本地音频文件'}</small></span><button type="button" onClick={() => playNotificationSound(sound)}>试听</button><button type="button" className={activeSoundId === sound.id ? 'selected' : ''} onClick={() => chooseActiveSound(sound.id)}>{activeSoundId === sound.id ? '使用中' : '使用'}</button><button type="button" className="notification-delete-button" aria-label={`删除${sound.name}`} onClick={() => { void removeSoundOption(sound) }}>删除</button></div>) : <div className="notification-sound-empty">还没有保存的提示音选项</div>}
        </div>
        <div className="notification-error-sound-card"><strong>报错提示音</strong><p>API 回复报错或生成失败时播放；成功回复不会播放。可先在上方保存本地音频，再选择使用。</p><div className="notification-error-sound-controls"><select aria-label="报错提示音" value={activeErrorSoundId} onChange={(event) => chooseActiveErrorSound(event.target.value)}><option value="">关闭</option><option value="system">系统提示音</option>{notificationSounds.map((sound) => <option value={sound.id} key={sound.id}>{sound.name}</option>)}</select><button type="button" disabled={!activeErrorSoundId} onClick={() => { if (activeErrorSoundId === 'system') playSystemNotificationSound(); else { const sound = notificationSounds.find((item) => item.id === activeErrorSoundId); if (sound) playNotificationSound(sound) } }}>试听</button></div></div>
      </section> : section === 'personalization' ? <section className="settings-subcontent personalization-content">
        <div className="wallpaper-settings-card">
          <strong>手机桌面壁纸</strong>
          <p>设置后会立即应用到桌面，并在下次打开时保留。</p>
          <img className="wallpaper-preview" src={wallpaperFilePreview || wallpaperUrl || savedLocalWallpaperPreview || defaultWallpaper} alt="桌面壁纸预览" onError={(event) => { if (wallpaperUrl && event.currentTarget.src === wallpaperUrl) setWallpaperError('图片加载失败，请检查链接是否可访问') }}/>
          <label className="wallpaper-url-label">图片 URL<input type="url" value={wallpaperUrl} onChange={(event) => { setWallpaperUrl(event.target.value); setWallpaperError(''); setWallpaperNotice('') }} placeholder="https://example.com/wallpaper.jpg" inputMode="url"/></label>
          <button type="button" className="wallpaper-action primary" onClick={() => { void applyWallpaperUrl() }}>应用 URL 壁纸</button>
          <div className="wallpaper-divider"><span>或</span></div>
          <input ref={wallpaperFileInput} className="wallpaper-file-input" type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0] ?? null; setWallpaperFile(file && file.type.startsWith('image/') ? file : null); setWallpaperError(''); setWallpaperNotice(''); event.currentTarget.value = '' }}/>
          <button type="button" className="wallpaper-action" onClick={() => wallpaperFileInput.current?.click()}><ImagePlus size={17}/>{wallpaperFile ? '更换本地图片' : '选择本地图片'}</button>
          {wallpaperFile && <><small className="wallpaper-file-name">已选择：{wallpaperFile.name}</small><button type="button" className="wallpaper-action primary" onClick={() => { void applyLocalWallpaper() }}>应用本地图片</button></>}
          <button type="button" className="wallpaper-reset-button" onClick={() => { void restoreDefaultWallpaper() }}>恢复默认壁纸</button>
          {wallpaperError && <p className="wallpaper-feedback error" role="alert">{wallpaperError}</p>}
          {wallpaperNotice && <p className="wallpaper-feedback" role="status">{wallpaperNotice}</p>}
        </div>
        <section className="wallpaper-history-card">
          <header><strong>历史壁纸</strong><small>{wallpaperHistory.length}/20</small></header>
          {wallpaperHistoryLoaded ? wallpaperHistory.length ? <div className="wallpaper-history-grid">{wallpaperHistory.map((entry) => {
            const preview = entry.kind === 'url' ? entry.url : entry.kind === 'local' ? wallpaperHistoryPreviews[entry.id] : defaultWallpaper
            const label = entry.kind === 'url' ? '网络壁纸' : entry.kind === 'local' ? '本地图片' : '默认壁纸'
            return <article className="wallpaper-history-item" key={entry.id}>
              <button type="button" className="wallpaper-history-apply" onClick={() => { void applyHistoryWallpaper(entry) }} aria-label={`应用${label}`}>
                <img src={preview || defaultWallpaper} alt={label} onError={(event) => { event.currentTarget.src = defaultWallpaper }}/>
                <span>{label}</span><time>{new Date(entry.updatedAt).toLocaleDateString()}</time>
              </button>
              <button type="button" className="wallpaper-history-delete" aria-label={`删除${label}`} onClick={() => { void removeWallpaperHistoryEntry(entry.id) }}><Trash2 size={15}/></button>
            </article>
          })}</div> : <p className="wallpaper-history-empty">还没有历史壁纸</p> : <p className="wallpaper-history-empty">正在读取历史壁纸…</p>}
        </section>
      </section> : <section className="settings-subcontent font-settings-content">{fontOptions.map(({ label, family }) => <button type="button" className={'settings-font-option' + (selectedFont === family ? ' selected' : '')} key={family} onClick={() => selectFont(family)}><span className="settings-font-name">{label.replace('PingFang ', '')}</span><span className="settings-font-sample" style={{ fontFamily: family === 'system' ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' : `"${family}"` }}>字体预览 Aa 你好</span>{selectedFont === family && <span className="settings-font-current">使用中</span>}</button>)}</section>}
    </div></main>
  }

  return <main className="app-shell"><div className="phone settings-phone" data-status-bar-color="#f2f2f7">
    <header className="settings-main-header"><button className="settings-home-back" onClick={onBackHome} aria-label="返回桌面"><ArrowLeft size={21}/></button><h1>设置</h1></header>
    <div className="settings-search"><Search size={17}/><input aria-label="搜索设置" placeholder="搜索"/></div>
    <section className="settings-profile-card"><div role="button" tabIndex={0} className="settings-profile-row account-profile-entry" onClick={() => { refreshAccounts(); setSection('accounts') }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); refreshAccounts(); setSection('accounts') } }}><UserAvatar className="settings-user-avatar"/><span className="settings-user-info"><strong className="settings-user-nickname">{localStorage.getItem('mira-profile-nickname') || 'User'}</strong><small className="settings-user-id">微信号：{getProfileWechatId()}</small></span><ChevronRight size={18}/></div><button type="button" className="settings-device-entry" onClick={() => setSection('device')}><span>我的设备</span><ChevronRight size={18}/></button></section>
    <section className="settings-list"><button onClick={() => setSection('api')}><span>API</span><ChevronRight size={18}/></button><button onClick={() => setSection('font')}><span>字体</span><ChevronRight size={18}/></button><button onClick={() => setSection('console')}><span>控制台</span><ChevronRight size={18}/></button><button onClick={() => setSection('notifications')}><span>通知</span><ChevronRight size={18}/></button><button onClick={() => setSection('personalization')}><span>系统个性化</span><ChevronRight size={18}/></button></section>
  </div></main>
}
