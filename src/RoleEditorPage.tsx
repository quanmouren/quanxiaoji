import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ChatTarget } from './ChatHome'
import { readDocxText } from './ChatHome'
import { loadEmojiGroups, type EmojiGroup } from './emojiStore'
import returnIcon from './assets/lts-return.png'
import { importSillyTavernCard, saveImportedCharacterWorldbook } from './sillyTavernCard'
import type { StoryPresetRegexRule } from './storyStore'
import { searchWeatherLocations, type UserWeatherLocation } from './userWeather'
import { loadWorldbooks, saveWorldbooks } from './worldbookStorage'
import { archiveConversation, deleteMemorySummary, generateMemorySummary, getMemoryState, rebuildMemoryVectors, saveMemorySummary, type MemorySummary } from './vectorMemory'
import { readChatMessages } from './chatRecordSearch'

type RoleEditorPageProps = { character: ChatTarget; onCancel: () => void; onSave: (character: ChatTarget) => void; onFindChatRecords?: () => void }
type CharacterDraft = { name: string; nickname: string; realName: string; birthday: string; note: string; appellation: string; persona: string; photo: string; userWeatherLocation: UserWeatherLocation | null; emojiGroupIds: string[]; worldbookIds: string[]; cardWorldbookIds: string[]; cardWorldbookTitles: string[]; cardRegexRules: StoryPresetRegexRule[]; sillyTavernCard: boolean; bilingualReplies: boolean; vectorMemoryEnabled: boolean; autoArchiveEnabled: boolean; archiveIntervalMessages: number; recentMessagesToSend: number; memoryRetrievalCount: number; memorySimilarityThreshold: number; replyMinCount: string; replyMaxCount: string; proactiveMessagesEnabled: boolean; proactiveMinWaitMinutes: string; proactiveMaxWaitMinutes: string }
type WorldbookEntryOption = { id?: string; comment?: string; name?: string; keys?: string[]; content?: string; enabled?: boolean; disable?: boolean }
type WorldbookOption = { id: string; title: string; section?: 'online' | 'offline'; category?: string; entries?: WorldbookEntryOption[] }

const validWorldbooks = (books: unknown): WorldbookOption[] => Array.isArray(books) ? books.filter((book): book is WorldbookOption => !!book && typeof book === 'object' && typeof (book as WorldbookOption).id === 'string' && typeof (book as WorldbookOption).title === 'string') : []

export default function RoleEditorPage({ character, onCancel, onSave, onFindChatRecords }: RoleEditorPageProps) {
  const [draft, setDraft] = useState<CharacterDraft>({
    name: character.name,
    nickname: character.nickname ?? '',
    realName: character.realName ?? character.name,
    birthday: character.birthday ?? '',
    note: character.note ?? '',
    appellation: character.appellation ?? '',
    persona: character.persona ?? '',
    photo: character.photo ?? '',
    userWeatherLocation: character.userWeatherLocation ?? null,
    emojiGroupIds: character.emojiGroupIds ?? [],
    worldbookIds: character.worldbookIds ?? [],
    cardWorldbookIds: character.cardWorldbookIds ?? [],
    cardWorldbookTitles: character.cardWorldbookTitles ?? [],
    cardRegexRules: (character as ChatTarget & { cardRegexRules?: StoryPresetRegexRule[] }).cardRegexRules ?? [],
    sillyTavernCard: character.sillyTavernCard ?? false,
    bilingualReplies: character.bilingualReplies ?? false,
    vectorMemoryEnabled: character.vectorMemoryEnabled ?? false,
    autoArchiveEnabled: character.autoArchiveEnabled ?? false,
    archiveIntervalMessages: character.archiveIntervalMessages ?? 200,
    recentMessagesToSend: character.recentMessagesToSend ?? 40,
    memoryRetrievalCount: character.memoryRetrievalCount ?? 4,
    memorySimilarityThreshold: character.memorySimilarityThreshold ?? 0.35,
    replyMinCount: String(character.replyMinCount ?? 2),
    replyMaxCount: String(character.replyMaxCount ?? 4),
    proactiveMessagesEnabled: character.proactiveMessagesEnabled ?? false,
    proactiveMinWaitMinutes: String(character.proactiveMinWaitMinutes ?? 10),
    proactiveMaxWaitMinutes: String(character.proactiveMaxWaitMinutes ?? 60),
  })
  const [error, setError] = useState('')
  const [emojiGroups, setEmojiGroups] = useState<EmojiGroup[]>([])
  const [worldbooks, setWorldbooks] = useState<WorldbookOption[]>([])
  const [memorySummaries, setMemorySummaries] = useState<MemorySummary[]>([])
  const [memoryProgressCount, setMemoryProgressCount] = useState(0)
  const [memoryError, setMemoryError] = useState('')
  const [memoryBusy, setMemoryBusy] = useState(false)
  const [expandedCardWorldbooks, setExpandedCardWorldbooks] = useState<Set<string>>(() => new Set())
  const [expandedCardEntries, setExpandedCardEntries] = useState<Set<string>>(() => new Set())
  const [weatherSearch, setWeatherSearch] = useState(character.userWeatherLocation?.name ?? '')
  const [weatherResults, setWeatherResults] = useState<UserWeatherLocation[]>([])
  const [weatherSearching, setWeatherSearching] = useState(false)
  const [offlineWorldbookSearch, setOfflineWorldbookSearch] = useState('')
  useEffect(() => {
    let mounted = true
    void loadEmojiGroups().then((groups) => {
      if (!mounted) return
      setEmojiGroups(groups)
    }).catch(() => { if (mounted) setEmojiGroups([{ id: 'favorites', name: '收藏', stickers: [] }]) })
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    let mounted = true
    void getMemoryState(character.id).then(({ summaries, progress }) => {
      if (!mounted) return
      setMemorySummaries(summaries)
      setMemoryProgressCount(progress.archivedMessageIds.length)
    }).catch((cause) => { if (mounted) setMemoryError(cause instanceof Error ? cause.message : '无法读取记忆') })
    return () => { mounted = false }
  }, [character.id])
  useEffect(() => {
    let mounted = true
    const refreshWorldbooks = () => { void loadWorldbooks<WorldbookOption>().then((books) => { if (mounted) setWorldbooks(validWorldbooks(books)) }).catch(() => { if (mounted) setWorldbooks([]) }) }
    refreshWorldbooks()
    window.addEventListener('wechat-reading-worldbooks-changed', refreshWorldbooks)
    return () => { mounted = false; window.removeEventListener('wechat-reading-worldbooks-changed', refreshWorldbooks) }
  }, [])
  useEffect(() => {
    const query = weatherSearch.trim()
    if (query.length < 2 || (draft.userWeatherLocation && query === draft.userWeatherLocation.name)) { setWeatherResults([]); setWeatherSearching(false); return }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setWeatherSearching(true)
      void searchWeatherLocations(query, controller.signal).then(setWeatherResults).catch((cause) => {
        if (!controller.signal.aborted) { setWeatherResults([]); setError(cause instanceof Error ? cause.message : '城市搜索失败') }
      }).finally(() => { if (!controller.signal.aborted) setWeatherSearching(false) })
    }, 320)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [weatherSearch, draft.userWeatherLocation])
  const selectedEmojiGroupIds = new Set(draft.emojiGroupIds)
  const boundOfflineWorldbookIds = new Set([
    ...draft.cardWorldbookIds,
    ...draft.worldbookIds.filter((id) => worldbooks.some((book) => book.id === id && book.section !== 'online')),
  ])
  const cardWorldbooks = worldbooks.filter((book) => boundOfflineWorldbookIds.has(book.id) && book.section !== 'online')
  const offlineWorldbooks = worldbooks.filter((book) => book.section !== 'online')
  const filteredOfflineWorldbooks = offlineWorldbooks.filter((book) => `${book.title} ${book.category}`.toLocaleLowerCase().includes(offlineWorldbookSearch.trim().toLocaleLowerCase()))
  const runMemoryArchive = async () => {
    setMemoryError('')
    setMemoryBusy(true)
    try {
      const records = await readChatMessages(character.id === 'mira' ? 'current' : `character:${character.id}`)
      const config = JSON.parse(localStorage.getItem('mira-api-config') ?? '{}') as { apiUrl?: string; apiKey?: string; model?: string; temperature?: number }
      const embedding = JSON.parse(localStorage.getItem('mira-embedding-config') ?? '{}') as { embeddingApiUrl?: string; embeddingApiKey?: string; embeddingModel?: string }
      if (!config.apiUrl?.trim() || !config.model?.trim()) throw new Error('请先在 API 设置中配置聊天模型')
      const result = await archiveConversation(character.id, records, Math.max(2, draft.archiveIntervalMessages), async (prompt, action) => generateMemorySummary({ apiUrl: config.apiUrl!, apiKey: config.apiKey, model: config.model!, temperature: config.temperature }, prompt).then((text) => { void action; return text }), embedding)
      const state = await getMemoryState(character.id)
      setMemorySummaries(state.summaries)
      setMemoryProgressCount(state.progress.archivedMessageIds.length)
      if (!result.archived) setMemoryError('没有可归档的新对话；请确认聊天记录已达到整理间隔并包含完整问答轮次。')
      else if (!result.summary?.vector.length) setMemoryError('摘要已保存，Embedding 暂不可用；普通聊天不受影响，可在配置接口后点击“重建索引”。')
    } catch (cause) { setMemoryError(cause instanceof Error ? cause.message : '记忆整理失败，聊天记录仍保留，可稍后重试') }
    finally { setMemoryBusy(false) }
  }
  const rebuildVectors = async () => {
    setMemoryError(''); setMemoryBusy(true)
    try {
      const embedding = JSON.parse(localStorage.getItem('mira-embedding-config') ?? '{}') as { embeddingApiUrl?: string; embeddingApiKey?: string; embeddingModel?: string }
      await rebuildMemoryVectors(character.id, embedding)
      setMemorySummaries((await getMemoryState(character.id)).summaries)
    } catch (cause) { setMemoryError(cause instanceof Error ? cause.message : '向量索引重建失败') }
    finally { setMemoryBusy(false) }
  }
  const editSummary = async (summary: MemorySummary) => {
    const content = window.prompt('编辑这条长期记忆摘要', summary.content)
    if (content === null || !content.trim()) return
    setMemoryBusy(true); setMemoryError('')
    try {
      const embedding = JSON.parse(localStorage.getItem('mira-embedding-config') ?? '{}') as { embeddingApiUrl?: string; embeddingApiKey?: string; embeddingModel?: string }
      const [vector] = await (await import('./vectorMemory')).createEmbeddings([content], embedding)
      await saveMemorySummary(character.id, { ...summary, content: content.trim(), vector })
      setMemorySummaries((await getMemoryState(character.id)).summaries)
    } catch (cause) { setMemoryError(cause instanceof Error ? cause.message : '摘要保存失败') }
    finally { setMemoryBusy(false) }
  }
  const removeSummary = async (summary: MemorySummary) => {
    if (!window.confirm('删除这条摘要？原始聊天记录会保留，之后可以重新整理。')) return
    try { await deleteMemorySummary(character.id, summary.id); const state = await getMemoryState(character.id); setMemorySummaries(state.summaries); setMemoryProgressCount(state.progress.archivedMessageIds.length) }
    catch (cause) { setMemoryError(cause instanceof Error ? cause.message : '删除摘要失败') }
  }
  const photoInput = useRef<HTMLInputElement>(null)
  const documentInput = useRef<HTMLInputElement>(null)
  const cardInput = useRef<HTMLInputElement>(null)

  const toggleCardWorldbookEntry = async (bookId: string, entryIndex: number, enabled: boolean) => {
    try {
      const stored = await loadWorldbooks<WorldbookOption>()
      const next = stored.map((book) => {
        if (book.id !== bookId || !Array.isArray(book.entries)) return book
        return { ...book, entries: book.entries.map((entry, index) => index === entryIndex ? { ...entry, enabled, disable: !enabled } : entry) }
      })
      await saveWorldbooks(next)
      setWorldbooks(next)
      window.dispatchEvent(new Event('wechat-reading-worldbooks-changed'))
      setError('')
    } catch {
      setError('保存世界书条目状态失败，请检查设备存储空间后重试')
    }
  }
  const toggleOfflineWorldbookBinding = (book: WorldbookOption, enabled: boolean) => {
    setDraft((current) => ({
      ...current,
      cardWorldbookIds: enabled ? [...new Set([...current.cardWorldbookIds, book.id])] : current.cardWorldbookIds.filter((id) => id !== book.id),
      worldbookIds: enabled ? [...new Set([...current.worldbookIds, book.id])] : current.worldbookIds.filter((id) => id !== book.id),
      cardWorldbookTitles: enabled ? [...new Set([...current.cardWorldbookTitles, book.title])] : current.cardWorldbookTitles.filter((title) => title !== book.title),
    }))
  }
  const renderCardWorldbook = (book: WorldbookOption) => {
    const bookExpanded = expandedCardWorldbooks.has(book.id)
    return <div className="role-editor-card-worldbook" key={book.id}>
      <button type="button" className="role-editor-card-worldbook-heading" aria-expanded={bookExpanded} onClick={() => setExpandedCardWorldbooks((current) => { const next = new Set(current); if (next.has(book.id)) next.delete(book.id); else next.add(book.id); return next })}>
        {bookExpanded ? <ChevronDown size={17}/> : <ChevronRight size={17}/>}
        <span><strong>{book.title}</strong><small>{book.section === 'online' ? '线上' : '线下'} · {book.category || '未分类'} · {book.entries?.length ?? 0} 个条目</small></span>
      </button>
      {bookExpanded && (book.entries?.length ? book.entries.map((entry, index) => {
        const enabled = entry.enabled !== false && entry.disable !== true
        const name = entry.comment || entry.name || `条目 ${index + 1}`
        const entryKey = `${book.id}-${entry.id ?? index}`
        const entryExpanded = expandedCardEntries.has(entryKey)
        return <div className={'role-editor-card-worldbook-entry' + (enabled ? ' enabled' : '')} key={entryKey}>
          <div className="role-editor-card-worldbook-entry-row">
            <button type="button" className="role-editor-card-worldbook-entry-expand" aria-expanded={entryExpanded} onClick={() => setExpandedCardEntries((current) => { const next = new Set(current); if (next.has(entryKey)) next.delete(entryKey); else next.add(entryKey); return next })}>
              {entryExpanded ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
              <strong>{name}</strong>
            </button>
            <input type="checkbox" checked={enabled} aria-label={`${enabled ? '停用' : '启用'}${name}`} onChange={(event) => toggleCardWorldbookEntry(book.id, index, event.target.checked)}/>
          </div>
          {entryExpanded && <div className="role-editor-card-worldbook-entry-details"><small>关键词：{entry.keys?.join('、') || '未设置'}</small><p>{entry.content || '暂无内容'}</p></div>}
        </div>
      }) : <div className="role-editor-worldbook-empty">这本世界书没有条目</div>)}
    </div>
  }

  const importPersona = async (file?: File) => {
    if (!file) return
    try {
      const text = /\.txt$/i.test(file.name) || file.type === 'text/plain' ? await file.text() : await readDocxText(file)
      if (!text.trim()) throw new Error('文档中没有可导入的文字')
      setDraft((current) => ({ ...current, persona: text }))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '文档导入失败，请检查文件格式')
    }
  }

  const importCard = async (file?: File) => {
    if (!file) return
    try {
      const card = await importSillyTavernCard(file)
      const bookId = card.worldbook ? await saveImportedCharacterWorldbook(card.worldbook) : ''
      const importedWorldbooks = bookId ? validWorldbooks(await loadWorldbooks()) : worldbooks
      setWorldbooks(importedWorldbooks)
      setDraft((current) => {
        const oldCardIds = new Set(current.cardWorldbookIds)
        const baseWorldbookIds = current.worldbookIds.filter((id) => !oldCardIds.has(id))
        return { ...current, name: card.name, realName: card.name, persona: card.persona, ...(card.photo ? { photo: card.photo } : {}), sillyTavernCard: true, cardRegexRules: card.regexRules ?? [], cardWorldbookIds: bookId ? [bookId] : [], cardWorldbookTitles: card.worldbook ? [card.worldbook.title] : [], worldbookIds: [...new Set([...baseWorldbookIds, ...(bookId ? [bookId] : [])])] }
      })
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '角色卡导入失败，请检查 PNG 或 JSON 文件')
    }
  }

  const choosePhoto = (file?: File) => {
    if (!file) return
    const image = new Image()
    const objectUrl = URL.createObjectURL(file)
    image.onload = () => {
      const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) {
        URL.revokeObjectURL(objectUrl)
        setError('图片读取失败，请重试')
        return
      }
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      setDraft((current) => ({ ...current, photo: canvas.toDataURL('image/jpeg', 0.82) }))
      setError('')
      URL.revokeObjectURL(objectUrl)
    }
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setError('图片读取失败，请重试')
    }
    image.src = objectUrl
  }

  const save = () => {
    const name = (draft.realName || draft.name).trim()
    const persona = draft.persona.trim()
    if (!name || !persona) {
      setError('真实姓名和角色人设为必填项')
      return
    }
    const replyMinCount = Number(draft.replyMinCount)
    const replyMaxCount = Number(draft.replyMaxCount)
    if (!Number.isInteger(replyMinCount) || !Number.isInteger(replyMaxCount) || replyMinCount < 1 || replyMaxCount < replyMinCount) {
      setError('回复条数范围无效，请确保最少条数不小于 1 且不大于最多条数')
      return
    }
    const proactiveMinWaitMinutes = Number(draft.proactiveMinWaitMinutes)
    const proactiveMaxWaitMinutes = Number(draft.proactiveMaxWaitMinutes)
    if (draft.proactiveMessagesEnabled && (!Number.isInteger(proactiveMinWaitMinutes) || !Number.isInteger(proactiveMaxWaitMinutes) || proactiveMinWaitMinutes < 1 || proactiveMaxWaitMinutes <= proactiveMinWaitMinutes)) {
      setError('主动发送时间范围无效，请填写至少 1 分钟，且最长期限必须大于最短等待时间')
      return
    }
    const availableGroupIds = new Set(emojiGroups.map((group) => group.id))
    const emojiGroupIds = draft.emojiGroupIds.filter((id) => availableGroupIds.has(id))
    const availableWorldbookIds = new Set(worldbooks.map((book) => book.id))
    const worldbookIds = draft.worldbookIds.filter((id) => availableWorldbookIds.has(id))
    const cardWorldbookIds = draft.cardWorldbookIds.filter((id) => availableWorldbookIds.has(id) && worldbooks.some((book) => book.id === id && book.section !== 'online'))
    const cardWorldbookTitles = worldbooks.filter((book) => cardWorldbookIds.includes(book.id)).map((book) => book.title)
    const nickname = draft.nickname.trim()
    const updated = { ...character, ...draft, name, realName: name, nickname, userWeatherLocation: draft.userWeatherLocation ?? undefined, persona, emojiGroupIds, worldbookIds, cardWorldbookIds, cardWorldbookTitles, replyMinCount, replyMaxCount, proactiveMinWaitMinutes, proactiveMaxWaitMinutes }
    try {
      if (character.id === 'mira') {
        localStorage.setItem('mira-role-profile', JSON.stringify({ ...draft, name, realName: name, nickname, userWeatherLocation: draft.userWeatherLocation ?? undefined, persona, emojiGroupIds, worldbookIds, cardWorldbookIds, cardWorldbookTitles, replyMinCount, replyMaxCount, proactiveMinWaitMinutes, proactiveMaxWaitMinutes }))
      } else {
        const roles = JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as ChatTarget[]
        const index = roles.findIndex((role) => role.id === character.id)
        if (index < 0) throw new Error('找不到该角色资料，请返回通讯录后重试')
        const nextRoles = [...roles]
        nextRoles[index] = updated
        localStorage.setItem('mira-custom-roles', JSON.stringify(nextRoles))
      }
      window.dispatchEvent(new CustomEvent('mira-role-updated', { detail: updated }))
      onSave(updated)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '角色资料保存失败，请重试')
    }
  }

  const requiredMissing = !draft.name.trim() || !draft.persona.trim()

  return <main className="app-shell"><div className="phone role-editor-phone">
    <header className="create-role-header role-editor-page-header">
      <button type="button" className="chat-back-button role-editor-back-button" aria-label="取消并返回聊天室" onClick={onCancel}><img src={returnIcon} alt=""/></button>
      <strong>编辑角色</strong>
      <button type="button" className="create-role-complete" disabled={requiredMissing} onClick={save}>保存</button>
    </header>
    {error && <div className="create-role-validation" role="alert">{error}</div>}
    <section className="create-role-fields role-editor-page-fields">
      <div className="create-role-photo-row"><span>头像</span><button type="button" className="create-role-photo" onClick={() => photoInput.current?.click()}>{draft.photo ? <img src={draft.photo} alt="头像预览"/> : <span>＋</span>}</button><input ref={photoInput} type="file" accept="image/*" hidden onChange={(event) => { choosePhoto(event.target.files?.[0]); event.currentTarget.value = '' }}/></div>
      {onFindChatRecords && <button type="button" className="role-editor-find-records" onClick={onFindChatRecords}><span>查找聊天记录</span><ChevronRight size={18}/></button>}
      <label>备注<input value={draft.note} placeholder="选填" onChange={(event) => setDraft({ ...draft, note: event.target.value })}/></label>
      <div className="role-editor-nickname-field"><label>网名<input value={draft.nickname} placeholder="选填；留空时暂用角色姓名" onChange={(event) => { setDraft({ ...draft, nickname: event.target.value }); setError('') }}/></label></div>
      <label>真名<input value={draft.realName} placeholder="必填" onChange={(event) => { setDraft({ ...draft, realName: event.target.value, name: event.target.value }); setError('') }}/></label>
      <label>角色生日<input value={draft.birthday} placeholder="选填" onChange={(event) => setDraft({ ...draft, birthday: event.target.value })}/></label><label>对用户的称呼<input value={draft.appellation} placeholder="选填" onChange={(event) => setDraft({ ...draft, appellation: event.target.value })}/></label>
      <div className="role-editor-weather-setting">
        <header><strong>知晓用户本地天气</strong>{draft.userWeatherLocation && <button type="button" onClick={() => { setDraft((current) => ({ ...current, userWeatherLocation: null })); setWeatherSearch(''); setWeatherResults([]) }}>清除城市</button>}</header>
        <p>选择城市后，聊天时会自动查询当前天气并作为背景信息提供给 AI。</p>
        <input className="role-editor-weather-search" type="search" value={weatherSearch} placeholder="搜索城市，例如：杭州" onChange={(event) => { setWeatherSearch(event.target.value); if (draft.userWeatherLocation && event.target.value !== draft.userWeatherLocation.name) setDraft((current) => ({ ...current, userWeatherLocation: null })) }}/>
        {draft.userWeatherLocation && <div className="role-editor-weather-selected">已选择：{[draft.userWeatherLocation.name, draft.userWeatherLocation.admin1, draft.userWeatherLocation.country].filter(Boolean).join(' · ')}</div>}
        {weatherSearching && <small className="role-editor-weather-status">正在搜索城市…</small>}
        {weatherResults.length > 0 && <div className="role-editor-weather-results" role="listbox" aria-label="城市搜索结果">{weatherResults.map((location, index) => <button type="button" role="option" aria-selected="false" key={`${location.latitude}-${location.longitude}-${index}`} onClick={() => { setDraft((current) => ({ ...current, userWeatherLocation: location })); setWeatherSearch(location.name); setWeatherResults([]); setError('') }}><strong>{location.name}</strong><small>{[location.admin1, location.country].filter(Boolean).join(' · ')}</small></button>)}</div>}
        {!draft.userWeatherLocation && !weatherResults.length && !weatherSearching && weatherSearch.trim().length >= 2 && <small className="role-editor-weather-status">没有匹配城市，请尝试更完整的名称。</small>}
        <small className="role-editor-weather-source">天气由 Open‑Meteo 提供，城市搜索和当前天气查询无需 API 密钥；结果缓存约 15 分钟。</small>
      </div>
      <div className="create-role-persona"><div><span>角色人设 <em>必填</em></span><div className="create-role-import-actions"><button type="button" onClick={() => documentInput.current?.click()}>导入 DOCX/TXT</button><button type="button" onClick={() => cardInput.current?.click()}>导入酒馆角色卡</button></div><input ref={documentInput} type="file" accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={(event) => { void importPersona(event.target.files?.[0]); event.currentTarget.value = '' }}/><input ref={cardInput} type="file" accept=".png,.json,image/png,application/json" hidden onChange={(event) => { void importCard(event.target.files?.[0]); event.currentTarget.value = '' }}/></div><textarea value={draft.persona} placeholder="请输入角色人设，或导入 DOCX/TXT / SillyTavern 角色卡" onChange={(event) => { setDraft({ ...draft, persona: event.target.value }); setError('') }}/></div>
      <div className="role-editor-bilingual-setting"><label><input type="checkbox" checked={draft.bilingualReplies} onChange={(event) => setDraft((current) => ({ ...current, bilingualReplies: event.target.checked }))}/><span><strong>双语回复与翻译</strong><small>适用于外国角色：AI 用角色对应的外语回复，点击消息可展开中文翻译。</small></span></label></div>
      <div className="role-editor-bilingual-setting"><label><input type="checkbox" checked={draft.vectorMemoryEnabled} onChange={(event) => setDraft((current) => ({ ...current, vectorMemoryEnabled: event.target.checked }))}/><span><strong>向量记忆</strong><small>按语义检索相关历史对话。需要在 API 设置中单独配置 Embedding 地址和模型。</small></span></label></div>
      {draft.vectorMemoryEnabled && <section className="role-editor-memory-settings"><header><strong>长期记忆整理</strong></header>
        <label className="role-editor-bilingual-setting"><input type="checkbox" checked={draft.autoArchiveEnabled} onChange={(event) => setDraft((current) => ({ ...current, autoArchiveEnabled: event.target.checked }))}/><span><strong>自动整理记忆</strong><small>达到间隔后，在下一次聊天请求时自动摘要已完成的对话；原始记录保留。</small></span></label>
        <div className="role-editor-memory-fields"><label>整理间隔<input type="number" min="20" step="20" value={draft.archiveIntervalMessages} onChange={(event) => setDraft((current) => ({ ...current, archiveIntervalMessages: Math.max(20, Number(event.target.value) || 200) }))}/><span>层</span></label><label>近期原文<input type="number" min="4" max="200" step="4" value={draft.recentMessagesToSend} onChange={(event) => setDraft((current) => ({ ...current, recentMessagesToSend: Math.max(4, Number(event.target.value) || 40) }))}/><span>层</span></label></div>
        <div className="role-editor-memory-fields"><label>检索摘要数<input type="number" min="1" max="12" value={draft.memoryRetrievalCount} onChange={(event) => setDraft((current) => ({ ...current, memoryRetrievalCount: Math.max(1, Math.min(12, Number(event.target.value) || 4)) }))}/></label><label>相似度阈值<input type="number" min="0" max="1" step="0.05" value={draft.memorySimilarityThreshold} onChange={(event) => setDraft((current) => ({ ...current, memorySimilarityThreshold: Math.max(0, Math.min(1, Number(event.target.value) || 0)) }))}/></label></div>
        <div className="role-editor-memory-toolbar"><strong>已归档 {memoryProgressCount} 层 · {memorySummaries.length} 条摘要</strong><button type="button" disabled={memoryBusy} onClick={() => { void runMemoryArchive() }}>立即整理</button><button type="button" disabled={memoryBusy || !memorySummaries.length} onClick={() => { void rebuildVectors() }}>重建索引</button></div>
        {memoryError && <p className="role-editor-memory-error" role="alert">{memoryError}</p>}
        {memorySummaries.length ? <div className="role-editor-memory-list">{memorySummaries.map((summary) => <article key={summary.id}><small>{summary.startAt ? new Date(summary.startAt).toLocaleDateString() : '时间未知'} — {summary.endAt ? new Date(summary.endAt).toLocaleDateString() : '时间未知'} · 覆盖 {summary.sourceMessageIds.length} 层</small><p>{summary.content}</p><div><button type="button" disabled={memoryBusy} onClick={() => { void editSummary(summary) }}>编辑</button><button type="button" onClick={() => { void removeSummary(summary) }}>删除摘要</button></div></article>)}</div> : <p className="role-editor-memory-empty">还没有摘要。自动整理会在下一次聊天请求时运行。</p>}
      </section>}
      <div className="role-editor-reply-range">
        <header><strong>每次回复条数</strong></header>
        <p>每次回复会在此范围内动态变化，AI 会按需要浓缩或扩写。</p>
        <div className="role-editor-reply-range-fields">
          <label>最少<input type="number" min="1" step="1" value={draft.replyMinCount} onChange={(event) => setDraft((current) => ({ ...current, replyMinCount: event.target.value }))}/></label>
          <span>至</span>
          <label>最多<input type="number" min="1" step="1" value={draft.replyMaxCount} onChange={(event) => setDraft((current) => ({ ...current, replyMaxCount: event.target.value }))}/></label>
          <span>条</span>
        </div>
      </div>
      <div className="role-editor-proactive-setting">
        <label className="role-editor-proactive-toggle"><input type="checkbox" checked={draft.proactiveMessagesEnabled} onChange={(event) => { setDraft((current) => ({ ...current, proactiveMessagesEnabled: event.target.checked })); setError('') }}/><span><strong>主动发送消息</strong><small>角色会在一段时间没有新消息后，结合聊天内容主动开启话题。</small></span></label>
        {draft.proactiveMessagesEnabled && <div className="role-editor-proactive-range"><label>最短等待<input type="number" min="1" step="1" value={draft.proactiveMinWaitMinutes} onChange={(event) => { setDraft((current) => ({ ...current, proactiveMinWaitMinutes: event.target.value })); setError('') }}/><span>分钟</span></label><span className="role-editor-proactive-to">至</span><label>最长期限<input type="number" min="2" step="1" value={draft.proactiveMaxWaitMinutes} onChange={(event) => { setDraft((current) => ({ ...current, proactiveMaxWaitMinutes: event.target.value })); setError('') }}/><span>分钟</span></label><small>最长期限必须大于最短等待时间；到期后会立即尝试发送。</small></div>}
        <p className="role-editor-proactive-note">仅在应用运行且网络与 AI 接口可用时触发；应用关闭或被系统挂起期间无法保证准时发送。</p>
      </div>
      {draft.sillyTavernCard ? <div className="role-editor-worldbook-section">
        <header><strong>角色自带世界书</strong><span>{cardWorldbooks.reduce((count, book) => count + (book.entries?.length ?? 0), 0)} 个条目</span></header>
        <p>可从本地世界书库重新绑定线下世界书。解除绑定只取消当前角色关联，不会删除世界书；条目开关仅影响微信聊天室。</p>
        <div className="role-editor-offline-worldbook-picker">
          <header><strong>绑定线下世界书</strong><span>已选 {cardWorldbooks.length} 本</span></header>
          <input type="search" value={offlineWorldbookSearch} placeholder="搜索本地线下世界书" aria-label="搜索线下世界书" onChange={(event) => setOfflineWorldbookSearch(event.target.value)}/>
          {filteredOfflineWorldbooks.length ? <div className="role-editor-worldbook-list">{filteredOfflineWorldbooks.map((book) => <label key={book.id}><input type="checkbox" checked={boundOfflineWorldbookIds.has(book.id)} onChange={(event) => toggleOfflineWorldbookBinding(book, event.target.checked)}/><span><strong>{book.title}</strong><small>线下 · {book.category || '未分类'} · {book.entries?.length ?? 0} 个条目</small></span></label>)}</div> : <div className="role-editor-worldbook-empty">{offlineWorldbookSearch.trim() ? '没有匹配的线下世界书' : '本地世界书库中还没有线下世界书；请先在桌面「世界书」应用中导入或创建。'}</div>}
        </div>
        {cardWorldbooks.length ? <div className="role-editor-worldbook-list">{cardWorldbooks.map(renderCardWorldbook)}</div> : <div className="role-editor-worldbook-empty">暂未绑定线下世界书</div>}
        <div className="role-editor-online-worldbooks">
          <header><strong>绑定线上世界书</strong><span>已选 {worldbooks.filter((book) => book.section === 'online' && draft.worldbookIds.includes(book.id)).length} 本</span></header>
          <p>选择后，这些线上世界书也会参与该角色的微信聊天室回复。</p>
          {worldbooks.some((book) => book.section === 'online') ? <div className="role-editor-worldbook-list">{worldbooks.filter((book) => book.section === 'online').map((book) => <label key={book.id}><input type="checkbox" checked={draft.worldbookIds.includes(book.id)} onChange={(event) => setDraft((current) => ({ ...current, worldbookIds: event.target.checked ? [...new Set([...current.worldbookIds, book.id])] : current.worldbookIds.filter((id) => id !== book.id) }))}/><span><strong>{book.title}</strong><small>线上 · {book.category || '未分类'} · {book.entries?.length ?? 0} 个条目</small></span></label>)}</div> : <div className="role-editor-worldbook-empty">世界书库中还没有线上世界书</div>}
        </div>
      </div> : <div className="role-editor-worldbook-section">
        <header><strong>世界书</strong><span>已绑定 {draft.worldbookIds.length} 本</span></header>
        <p>绑定后，匹配到关键词的条目会按各自注入位置加入发送给 AI 的上下文。</p>
        {worldbooks.length ? <div className="role-editor-worldbook-list">{worldbooks.map((book) => <label key={book.id}><input type="checkbox" checked={draft.worldbookIds.includes(book.id)} onChange={(event) => setDraft((current) => ({ ...current, worldbookIds: event.target.checked ? [...current.worldbookIds, book.id] : current.worldbookIds.filter((id) => id !== book.id) }))}/><span><strong>{book.title}</strong><small>{book.section === 'online' ? '线上' : book.section === 'offline' ? '线下' : '未分类'} · {book.category || '未分类'} · {book.entries?.length ?? 0} 个条目</small></span></label>)}</div> : <div className="role-editor-worldbook-empty">尚无世界书，请先在桌面「世界书」应用中创建或导入。</div>}
      </div>}
      <div className="role-editor-emoji-section">
        <header><strong>角色可用表情包</strong><span>已选 {draft.emojiGroupIds.length}</span></header>
        <p>选择后，角色可以在回复中使用这些表情包。</p>
        {emojiGroups.length > 0 ? <div className="role-editor-emoji-groups role-editor-emoji-group-list">{emojiGroups.map((group) => <button type="button" className={'role-editor-emoji-group-option' + (selectedEmojiGroupIds.has(group.id) ? ' selected' : '')} key={group.id} aria-pressed={selectedEmojiGroupIds.has(group.id)} onClick={() => setDraft((current) => ({ ...current, emojiGroupIds: current.emojiGroupIds.includes(group.id) ? current.emojiGroupIds.filter((id) => id !== group.id) : [...current.emojiGroupIds, group.id] }))}><span className="role-editor-group-check">{selectedEmojiGroupIds.has(group.id) ? '✓' : ''}</span><span className="role-editor-group-name">{group.name}</span><small>{group.stickers.length} 个表情</small></button>)}</div> : <div className="role-editor-sticker-empty">尚未导入表情包</div>}
      </div>
    </section>
  </div></main>
}
