import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Download, FileUp, Plus, Trash2 } from 'lucide-react'
import { readDocxText } from './ChatHome'
import './WorldbookPage.css'
import returnIcon from './assets/lts-return.png'
import messageAddIcon from './assets/xxlb-jiahao.png'
import { loadWorldbooks, saveWorldbooks } from './worldbookStorage'

type Section = 'online' | 'offline'
type WorldbookEntry = {
  id: string
  comment: string
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  constant: boolean
  selective: boolean
  insertionOrder: number
  position: number
  depth: number
  metadata: Record<string, unknown>
}
type Worldbook = { id: string; title: string; section: Section; category: string; createdAt: number; entries: WorldbookEntry[] }
type CategoryStore = Record<Section, string[]>
const BOOKS_KEY = 'wechat-reading-worldbooks'
const CATEGORIES_KEY = 'wechat-reading-worldbook-categories'
const defaultCategories: CategoryStore = { online: [], offline: [] }
const ENTRY_FIELDS = new Set(['id', 'uid', 'comment', 'name', 'title', 'key', 'keys', 'keysecondary', 'secondary_keys', 'secondaryKeys', 'content', 'enabled', 'disable', 'constant', 'selective', 'order', 'insertion_order', 'insertionOrder', 'position', 'depth', 'metadata'])
const injectionPositions = [
  { value: 0, label: '角色定义之前' },
  { value: 1, label: '角色定义之后' },
  { value: 2, label: '示例消息之前' },
  { value: 3, label: '示例消息之后' },
  { value: 4, label: '@ Depth（指定聊天深度）' },
  { value: 5, label: '作者注记顶部' },
  { value: 6, label: '作者注记底部' },
]
function injectionPositionLabel(value: number) { return injectionPositions.find((option) => option.value === value)?.label ?? `位置 ${value}` }

function readJson<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback }
}
function saveCategories(categories: CategoryStore) { localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories)) }
function makeId() { return `worldbook_${Date.now()}_${Math.random().toString(36).slice(2, 8)}` }
function sectionValue(value: unknown, fallback: Section = 'offline'): Section { return value === 'online' || value === '线上' ? 'online' : value === 'offline' || value === '线下' ? 'offline' : fallback }
function parseKeywords(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean)
  if (typeof value === 'string') return value.split(/[,，\n;]/).map((item) => item.trim()).filter(Boolean)
  return []
}
function normalizeEntry(input: unknown, index: number): WorldbookEntry {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : { content: String(input ?? '') }
  const metadata = { ...(raw.metadata && typeof raw.metadata === 'object' ? raw.metadata as Record<string, unknown> : {}) }
  for (const [key, value] of Object.entries(raw)) if (!ENTRY_FIELDS.has(key)) metadata[key] = value
  const disable = raw.disable === true
  const constant = Boolean(raw.constant)
  return {
    id: String(raw.id ?? raw.uid ?? `entry_${index}_${Math.random().toString(36).slice(2, 6)}`),
    comment: String(raw.comment ?? raw.name ?? raw.title ?? ''),
    keys: parseKeywords(raw.keys ?? raw.key),
    secondaryKeys: parseKeywords(raw.secondaryKeys ?? raw.secondary_keys ?? raw.keysecondary),
    content: String(raw.content ?? raw.text ?? ''),
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : !disable,
    constant,
    selective: constant ? false : Boolean(raw.selective),
    insertionOrder: Number(raw.insertionOrder ?? raw.insertion_order ?? raw.order) || 0,
    position: Number(raw.position) || 0,
    depth: Number(raw.depth) || 0,
    metadata,
  }
}
function normalizeBook(input: unknown, fallback: { title: string; section: Section; category: string }, index = 0): Worldbook | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const entriesValue = raw.entries
  let sourceEntries: unknown[] = []
  if (Array.isArray(entriesValue)) sourceEntries = entriesValue
  else if (entriesValue && typeof entriesValue === 'object') sourceEntries = Object.entries(entriesValue as Record<string, unknown>).map(([key, value]) => ({ uid: key, ...(value && typeof value === 'object' ? value as Record<string, unknown> : { content: String(value ?? '') }) }))
  else if (raw.content !== undefined || raw.text !== undefined) sourceEntries = [raw]
  const title = String(raw.title ?? raw.name ?? raw.bookName ?? fallback.title).trim() || fallback.title
  const section = sectionValue(raw.section ?? raw.type, fallback.section)
  const category = String(raw.category ?? raw.subcategory ?? fallback.category).trim() || '未分类'
  const entries = sourceEntries.map(normalizeEntry)
  return { id: String(raw.id ?? makeId()), title, section, category, createdAt: Number(raw.createdAt) || Date.now() + index, entries }
}
function normalizeStoredBooks(raw: unknown): Worldbook[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item, index) => normalizeBook(item, { title: '未命名世界书', section: 'offline', category: '未分类' }, index)).filter((book): book is Worldbook => book !== null)
}
function parseImportedBooks(parsed: unknown, filename: string, fallbackSection: Section, fallbackCategory: string): { books: Worldbook[]; categories?: Partial<CategoryStore> } {
  const fileTitle = filename.replace(/\.(json|txt|docx)$/i, '') || '未命名世界书'
  const wrapper = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  const categories = wrapper?.categories && typeof wrapper.categories === 'object' ? wrapper.categories as Partial<CategoryStore> : undefined
  const bundled = wrapper && Array.isArray(wrapper.worldbooks)
  if (bundled) {
    const books = (wrapper!.worldbooks as unknown[]).map((book, index) => normalizeBook(book, { title: fileTitle, section: fallbackSection, category: fallbackCategory }, index)).filter((book): book is Worldbook => book !== null)
    if (books.length) return { books, categories }
  }

  if (Array.isArray(parsed)) {
    const looksLikeBooks = parsed.some((item) => item && typeof item === 'object' && ('entries' in item || 'title' in item || 'name' in item))
    if (looksLikeBooks) return { books: parsed.map((item, index) => normalizeBook(item, { title: `${fileTitle} ${index + 1}`, section: fallbackSection, category: fallbackCategory }, index)).filter((book): book is Worldbook => book !== null), categories }
    return { books: [{ id: makeId(), title: fileTitle, section: fallbackSection, category: fallbackCategory, createdAt: Date.now(), entries: parsed.map(normalizeEntry) }], categories }
  }
  if (!wrapper) throw new Error('JSON 根节点必须是对象或数组')

  const characterBook = (wrapper.data && typeof wrapper.data === 'object' ? (wrapper.data as Record<string, unknown>).character_book : undefined)
    ?? wrapper.character_book
  if (characterBook && typeof characterBook === 'object') {
    const book = normalizeBook(characterBook, { title: String(wrapper.name ?? wrapper.title ?? fileTitle), section: fallbackSection, category: fallbackCategory })
    if (book && book.entries.length) return { books: [book], categories }
  }
  if (wrapper.entries !== undefined) {
    const book = normalizeBook(wrapper, { title: fileTitle, section: fallbackSection, category: fallbackCategory })
    if (book?.entries.length) return { books: [book], categories }
  }
  if (wrapper.content !== undefined || wrapper.text !== undefined) {
    const book = normalizeBook(wrapper, { title: fileTitle, section: fallbackSection, category: fallbackCategory })
    if (book) return { books: [book], categories }
  }
  throw new Error('没有找到 entries、character_book 或内容字段')
}
function exportEntry(entry: WorldbookEntry, uid: number) {
  return {
    ...entry.metadata,
    uid,
    key: entry.keys,
    keysecondary: entry.secondaryKeys,
    comment: entry.comment,
    content: entry.content,
    constant: entry.constant,
    selective: entry.selective,
    order: entry.insertionOrder,
    position: entry.position,
    depth: entry.depth,
    disable: !entry.enabled,
  }
}
function xmlEscape(value: string) { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;') }
function crc32(bytes: Uint8Array) { let crc = -1; for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0) }; return (crc ^ -1) >>> 0 }
function createDocx(books: Worldbook[]): Blob {
  const encoder = new TextEncoder()
  const paragraphs = books.flatMap((book) => [book.title, `分类：${book.section === 'online' ? '线上' : '线下'}`, `子分类：${book.category || '未分类'}`, ...book.entries.flatMap((entry, index) => [`${index + 1}. ${entry.comment || '未命名条目'}`, `关键词：${entry.keys.join('、')}`, ...(entry.secondaryKeys.length ? [`次关键词：${entry.secondaryKeys.join('、')}`] : []), ...entry.content.split(/\r?\n/), '']), ''])
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((line) => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`).join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  const files = [
    { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', text: documentXml },
  ]
  const localParts: Uint8Array[] = []; const centralParts: Uint8Array[] = []; let offset = 0; let centralSize = 0
  const put16 = (view: DataView, at: number, value: number) => view.setUint16(at, value, true); const put32 = (view: DataView, at: number, value: number) => view.setUint32(at, value, true)
  for (const file of files) {
    const name = encoder.encode(file.name); const data = encoder.encode(file.text); const crc = crc32(data)
    const local = new Uint8Array(30 + name.length); const lv = new DataView(local.buffer); put32(lv, 0, 0x04034b50); put16(lv, 4, 20); put16(lv, 6, 0x0800); put16(lv, 8, 0); put16(lv, 10, 0); put16(lv, 12, 0x21); put32(lv, 14, crc); put32(lv, 18, data.length); put32(lv, 22, data.length); put16(lv, 26, name.length); put16(lv, 28, 0); local.set(name, 30); localParts.push(local, data)
    const central = new Uint8Array(46 + name.length); const cv = new DataView(central.buffer); put32(cv, 0, 0x02014b50); put16(cv, 4, 20); put16(cv, 6, 20); put16(cv, 8, 0x0800); put16(cv, 10, 0); put16(cv, 12, 0); put16(cv, 14, 0x21); put32(cv, 16, crc); put32(cv, 20, data.length); put32(cv, 24, data.length); put16(cv, 28, name.length); put16(cv, 30, 0); put16(cv, 32, 0); put16(cv, 34, 0); put16(cv, 36, 0); put32(cv, 38, 0); put32(cv, 42, offset); central.set(name, 46); centralParts.push(central); centralSize += central.length; offset += local.length + data.length
  }
  const end = new Uint8Array(22); const ev = new DataView(end.buffer); put32(ev, 0, 0x06054b50); put16(ev, 4, 0); put16(ev, 6, 0); put16(ev, 8, files.length); put16(ev, 10, files.length); put32(ev, 12, centralSize); put32(ev, 16, offset); put16(ev, 20, 0)
  const chunks = [...localParts, ...centralParts, end]; const merged = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0)); let cursor = 0; for (const chunk of chunks) { merged.set(chunk, cursor); cursor += chunk.length }
  return new Blob([merged.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
function download(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
function safeFilename(name: string) { return (name.trim() || '世界书').replace(/[\\/:*?"<>|]/g, '_') }
function newEntry(): WorldbookEntry { return { id: makeId(), comment: '', keys: [], secondaryKeys: [], content: '', enabled: true, constant: false, selective: false, insertionOrder: 100, position: 0, depth: 0, metadata: {} } }

export default function WorldbookPage({ onBack }: { onBack: () => void }) {
  const [books, setBooks] = useState<Worldbook[]>([])
  const [categories, setCategories] = useState<CategoryStore>(() => ({ ...defaultCategories, ...readJson(CATEGORIES_KEY, defaultCategories) }))
  const [section, setSection] = useState<Section>('online')
  const [activeCategory, setActiveCategory] = useState('全部')
  const [draft, setDraft] = useState<Worldbook | null>(null)
  const [entryDraft, setEntryDraft] = useState<WorldbookEntry | null>(null)
  const [detailBook, setDetailBook] = useState<Worldbook | null>(null)
  const [expandedEntryIds, setExpandedEntryIds] = useState<Set<string>>(() => new Set())
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  const [exportSelection, setExportSelection] = useState<string[]>([])
  const [exportFormat, setExportFormat] = useState<'txt' | 'json' | 'docx'>('json')
  const fileRef = useRef<HTMLInputElement>(null)
  const visibleBooks = useMemo(() => books.filter((book) => book.section === section && (activeCategory === '全部' || book.category === activeCategory)), [books, section, activeCategory])
  const persistBooks = async (next: Worldbook[]) => {
    try {
      await saveWorldbooks(next)
      setBooks(next)
      try { localStorage.removeItem(BOOKS_KEY) } catch { /* The IndexedDB copy is already durable. */ }
      window.dispatchEvent(new Event('wechat-reading-worldbooks-changed'))
      return true
    } catch (cause) {
      window.alert(`世界书保存失败：${cause instanceof Error ? cause.message : '无法写入本地存储'}`)
      return false
    }
  }
  useEffect(() => {
    let mounted = true
    void loadWorldbooks<Worldbook>().then((stored) => { if (mounted) setBooks(normalizeStoredBooks(stored)) }).catch((cause) => {
      if (mounted) window.alert(`世界书读取失败：${cause instanceof Error ? cause.message : '无法读取本地存储'}`)
    })
    return () => { mounted = false }
  }, [])
  const persistCategories = (next: CategoryStore) => { setCategories(next); saveCategories(next) }
  const toggleEntryExpanded = (id: string) => setExpandedEntryIds((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const resolveDetailBookChanges = () => {
    if (!detailBook) return null
    const original = books.find((book) => book.id === detailBook.id)
    if (original && JSON.stringify(original) !== JSON.stringify(detailBook)) {
      if (window.confirm('条目设置已修改，是否保存？\n选择“取消”将放弃本次修改。')) {
        persistBooks(books.map((book) => book.id === detailBook.id ? detailBook : book))
        return detailBook
      }
      return original
    }
    return detailBook
  }
  const closeDetailBook = () => { resolveDetailBookChanges(); setDetailBook(null) }
  const handlePageBack = () => { if (detailBook) resolveDetailBookChanges(); onBack() }
  const toggleDetailEntryEnabled = (id: string) => setDetailBook((book) => book ? { ...book, entries: book.entries.map((entry) => entry.id === id ? { ...entry, enabled: !entry.enabled } : entry) } : book)
  const updateDetailEntry = (id: string, changes: Partial<WorldbookEntry>) => setDetailBook((book) => book ? { ...book, entries: book.entries.map((entry) => entry.id === id ? { ...entry, ...changes } : entry) } : book)
  const addDetailEntry = () => {
    const entry = { ...newEntry(), insertionOrder: (detailBook?.entries.length ?? 0) + 1 }
    setDetailBook((book) => book ? { ...book, entries: [...book.entries, entry] } : book)
    setExpandedEntryIds((current) => new Set(current).add(entry.id))
  }
  const moveDetailEntry = (id: string, direction: -1 | 1) => setDetailBook((book) => {
    if (!book) return book
    const index = book.entries.findIndex((entry) => entry.id === id)
    const nextIndex = index + direction
    if (index < 0 || nextIndex < 0 || nextIndex >= book.entries.length) return book
    const entries = [...book.entries]
    ;[entries[index], entries[nextIndex]] = [entries[nextIndex], entries[index]]
    return { ...book, entries: entries.map((entry, order) => ({ ...entry, insertionOrder: order + 1 })) }
  })
  const deleteDetailEntry = (entry: WorldbookEntry) => {
    if (!window.confirm(`确定删除条目“${entry.comment || '未命名条目'}”吗？`)) return
    setDetailBook((book) => book ? { ...book, entries: book.entries.filter((item) => item.id !== entry.id) } : book)
    setExpandedEntryIds((current) => { const next = new Set(current); next.delete(entry.id); return next })
  }
  const saveDetailBook = () => {
    if (!detailBook?.title.trim()) { window.alert('请填写世界书名称'); return }
    persistBooks(books.map((book) => book.id === detailBook.id ? detailBook : book))
  }
  useEffect(() => {
    const handleAndroidBack = (event: Event) => {
      if (!detailBook) return
      event.preventDefault()
      closeDetailBook()
    }
    window.addEventListener('miru-android-back', handleAndroidBack)
    return () => window.removeEventListener('miru-android-back', handleAndroidBack)
  }, [detailBook, books])
  const exportSelected = () => {
    const selected = books.filter((book) => exportSelection.includes(book.id))
    if (!selected.length) { window.alert('请先选择要导出的世界书'); return }
    const filename = selected.length === 1 ? safeFilename(selected[0].title) : `已选${selected.length}本世界书`
    if (exportFormat === 'json') {
      const content = selected.length === 1
        ? { name: selected[0].title, section: selected[0].section, category: selected[0].category, entries: Object.fromEntries(selected[0].entries.map((entry, index) => [String(index), exportEntry(entry, index)])) }
        : { format: 'wechat-reading-worldbooks', version: 2, categories, worldbooks: selected }
      download(new Blob([JSON.stringify(content, null, 2)], { type: 'application/json;charset=utf-8' }), `${filename}.json`)
    } else if (exportFormat === 'txt') {
      const text = selected.map((book) => [`【世界书：${book.title}】`, `分类：${book.section === 'online' ? '线上' : '线下'} / ${book.category || '未分类'}`, ...book.entries.flatMap((entry, index) => ['', `${index + 1}. ${entry.comment || '未命名条目'}`, `关键词：${entry.keys.join('、')}`, ...(entry.secondaryKeys.length ? [`次关键词：${entry.secondaryKeys.join('、')}`] : []), entry.content])].join('\n')).join('\n\n--------------------\n\n')
      download(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${filename}.txt`)
    } else download(createDocx(selected), `${filename}.docx`)
    setExportDialogOpen(false)
  }
  const importFile = async (file: File) => {
    try {
      if (file.name.toLowerCase().endsWith('.txt')) {
        const content = await file.text(); const entry = newEntry(); entry.content = content
        await persistBooks([...books, { id: makeId(), title: file.name.replace(/\.txt$/i, '') || '未命名世界书', section, category: activeCategory === '全部' ? '未分类' : activeCategory, createdAt: Date.now(), entries: [entry] }]); return
      }
      if (file.name.toLowerCase().endsWith('.docx')) {
        const text = (await readDocxText(file)).replace(/\r/g, ''); const lines = text.split('\n'); const title = file.name.replace(/\.docx$/i, '').trim() || '未命名世界书'
        const sectionIndex = lines.findIndex((line) => line.startsWith('分类：'))
        const categoryIndex = lines.findIndex((line) => line.startsWith('子分类：'))
        const sectionLine = sectionIndex >= 0 ? lines[sectionIndex] : undefined
        const categoryLine = categoryIndex >= 0 ? lines[categoryIndex] : undefined
        const importedSection = sectionLine ? sectionValue(sectionLine.slice(3).trim(), section) : section
        const category = categoryLine ? categoryLine.slice(4).trim() : '未分类'
        const content = lines.filter((_line, index) => index !== sectionIndex && index !== categoryIndex).join('\n').trim()
        const entry = newEntry()
        entry.comment = '全文'
        entry.content = content
        entry.constant = true
        await persistBooks([...books, { id: makeId(), title, section: importedSection, category: category || '未分类', createdAt: Date.now(), entries: [entry] }]); return
      }
      const parsed = JSON.parse(await file.text()) as unknown
      const imported = parseImportedBooks(parsed, file.name, section, activeCategory === '全部' ? '未分类' : activeCategory)
      const nextCategories = { online: [...categories.online], offline: [...categories.offline] }
      for (const value of ['online', 'offline'] as const) for (const category of imported.categories?.[value] ?? []) if (typeof category === 'string' && category.trim() && !nextCategories[value].includes(category.trim())) nextCategories[value].push(category.trim())
      for (const book of imported.books) if (book.category !== '未分类' && !nextCategories[book.section].includes(book.category)) nextCategories[book.section].push(book.category)
      persistCategories(nextCategories)
      if (await persistBooks([...books, ...imported.books])) window.alert(`已导入 ${imported.books.length} 本世界书，共 ${imported.books.reduce((count, book) => count + book.entries.length, 0)} 个条目`)
    } catch (error) { window.alert(`导入失败：${error instanceof Error ? error.message : '请确认文件格式正确'}`) }
  }
  const saveDraft = () => { if (!draft?.title.trim()) { window.alert('请填写世界书名称'); return } persistBooks(draft.id && books.some((book) => book.id === draft.id) ? books.map((book) => book.id === draft.id ? draft : book) : [...books, { ...draft, id: makeId(), createdAt: Date.now() }]); setDraft(null) }
  const saveEntry = () => { if (!entryDraft || !draft) return; const existing = draft.entries.some((entry) => entry.id === entryDraft.id); setDraft({ ...draft, entries: existing ? draft.entries.map((entry) => entry.id === entryDraft.id ? entryDraft : entry) : [...draft.entries, entryDraft] }); setEntryDraft(null) }
  const addCategory = () => { const name = window.prompt(`添加${section === 'online' ? '线上' : '线下'}子分类名称`); if (!name?.trim()) return; const clean = name.trim(); if (categories[section].includes(clean)) { window.alert('该分类已存在'); return } persistCategories({ ...categories, [section]: [...categories[section], clean] }); setActiveCategory(clean) }
  const deleteBook = (book: Worldbook) => { if (window.confirm(`确定删除「${book.title}」吗？`)) { persistBooks(books.filter((item) => item.id !== book.id)); setDetailBook(null) } }

  return <main className="worldbook-page">
    <header className="worldbook-header"><button className="worldbook-back" onClick={handlePageBack} aria-label="返回"><img src={returnIcon} alt=""/></button><div className="worldbook-heading"><BookOpen size={20}/><span>世界书</span></div><div className="worldbook-header-actions"><button className="worldbook-export-all" onClick={() => { setExportSelection(books.map((book) => book.id)); setExportDialogOpen(true) }} aria-label="导出世界书"><Download size={16}/></button><button className="worldbook-create-menu-button" onClick={() => setCreateMenuOpen((open) => !open)} aria-label="创建或导入世界书" aria-expanded={createMenuOpen}><img src={messageAddIcon} alt=""/></button>{createMenuOpen && <div className="worldbook-create-menu"><button onClick={() => { setCreateMenuOpen(false); setDraft({ id: '', title: '', section, category: activeCategory === '全部' ? '未分类' : activeCategory, createdAt: Date.now(), entries: [] }) }}><Plus size={18}/><span>手动创建世界书</span></button><button onClick={() => { setCreateMenuOpen(false); fileRef.current?.click() }}><FileUp size={18}/><span>导入世界书</span></button></div>}</div></header>
    <input ref={fileRef} type="file" accept=".docx,.txt,.json,text/plain,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.currentTarget.value = '' }}/>
    {exportDialogOpen && <div className="worldbook-modal-backdrop worldbook-export-backdrop" onClick={() => setExportDialogOpen(false)}><section className="worldbook-modal worldbook-export-modal" onClick={(event) => event.stopPropagation()}><h2>导出世界书</h2><div className="worldbook-export-formats">{(['txt', 'json', 'docx'] as const).map((format) => <label key={format}><input type="radio" name="worldbook-export-format" checked={exportFormat === format} onChange={() => setExportFormat(format)}/>{format.toUpperCase()}</label>)}</div><div className="worldbook-export-select-all"><strong>选择要导出的世界书</strong><button onClick={() => setExportSelection(exportSelection.length === books.length ? [] : books.map((book) => book.id))}>{exportSelection.length === books.length ? '取消全选' : '全选'}</button></div><div className="worldbook-export-book-list">{books.length ? books.map((book) => <label key={book.id}><input type="checkbox" checked={exportSelection.includes(book.id)} onChange={(event) => setExportSelection((current) => event.target.checked ? [...current, book.id] : current.filter((id) => id !== book.id))}/><span>{book.title}</span><small>{book.entries.length} 个条目</small></label>) : <p>暂无可导出的世界书</p>}</div><footer><button onClick={() => setExportDialogOpen(false)}>取消</button><button className="save" disabled={!exportSelection.length} onClick={exportSelected}>导出所选</button></footer></section></div>}
    <nav className="worldbook-sections">{(['online', 'offline'] as Section[]).map((value) => <button key={value} className={section === value ? 'selected' : ''} onClick={() => { setSection(value); setActiveCategory('全部') }}>{value === 'online' ? '线上' : '线下'}<span>{books.filter((book) => book.section === value).length}</span></button>)}</nav>
    <div className="worldbook-category-row"><button className={activeCategory === '全部' ? 'selected' : ''} onClick={() => setActiveCategory('全部')}>全部</button><button className={activeCategory === '未分类' ? 'selected' : ''} onClick={() => setActiveCategory('未分类')}>未分类</button>{categories[section].map((category) => <button key={category} className={activeCategory === category ? 'selected' : ''} onClick={() => setActiveCategory(category)}>{category}</button>)}<button className="worldbook-add-category" onClick={addCategory}><Plus size={15}/>分类</button></div>
    <section className="worldbook-list">{visibleBooks.length === 0 ? <div className="worldbook-empty"><BookOpen size={42}/><p>这里还没有世界书</p><span>可以导入 DOCX / JSON，或新建一本</span></div> : visibleBooks.map((book) => <button type="button" className="worldbook-card" key={book.id} onClick={() => { setExpandedEntryIds(new Set()); setDetailBook(book) }}><span className="worldbook-title">{book.title}</span><span className="worldbook-meta">{book.section === 'online' ? '线上' : '线下'} · {book.category || '未分类'} · {book.entries.length} 个条目</span></button>)}</section>
    {detailBook && <div className="worldbook-modal-backdrop worldbook-detail-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeDetailBook() }}>
      <section className="worldbook-modal worldbook-detail-modal" onClick={(event) => event.stopPropagation()}>
        <header className="worldbook-detail-heading"><div className="worldbook-detail-fields">
          <label>世界书名称<input value={detailBook.title} onChange={(event) => setDetailBook({ ...detailBook, title: event.target.value })} placeholder="输入世界书名称"/></label>
          <div className="worldbook-modal-pickers">
            <label>类型<select value={detailBook.section} onChange={(event) => { const nextSection = event.target.value as Section; setDetailBook({ ...detailBook, section: nextSection, category: categories[nextSection].includes(detailBook.category) ? detailBook.category : '未分类' }) }}><option value="online">线上</option><option value="offline">线下</option></select></label>
            <label>分类<select value={detailBook.category} onChange={(event) => setDetailBook({ ...detailBook, category: event.target.value })}><option value="未分类">未分类</option>{detailBook.category !== '未分类' && !categories[detailBook.section].includes(detailBook.category) && <option value={detailBook.category}>{detailBook.category}</option>}{categories[detailBook.section].map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
          </div>
          <p>{detailBook.entries.length} 个条目</p>
        </div></header>
        <div className="worldbook-detail-actions">
          <button className="worldbook-detail-save" onClick={saveDetailBook}>保存修改</button>
          <button className="worldbook-detail-add" onClick={addDetailEntry}><Plus size={14}/>添加条目</button>
          <button className="danger" onClick={() => deleteBook(detailBook)}>删除</button>
        </div>
        <h3>条目（{detailBook.entries.length}）</h3>
        <div className="worldbook-detail-entries">{detailBook.entries.map((entry, index) => {
          const expanded = expandedEntryIds.has(entry.id)
          return <article className={expanded ? 'expanded' : ''} key={entry.id}>
            <div className="worldbook-entry-summary">
              <button type="button" className="worldbook-entry-summary-toggle" aria-expanded={expanded} onClick={() => toggleEntryExpanded(entry.id)}>
                <span className="worldbook-entry-summary-main"><strong>{entry.comment || `条目 ${index + 1}`}</strong><small>{entry.constant ? '常驻注入' : '关键词触发'}</small></span>
                <span className={'worldbook-entry-chevron' + (expanded ? ' open' : '')}>›</span>
              </button>
              <button type="button" role="switch" aria-checked={entry.enabled} aria-label={`${entry.comment || `条目 ${index + 1}`}${entry.enabled ? '已启用' : '已停用'}`} className={'worldbook-entry-switch' + (entry.enabled ? ' on' : '')} onClick={() => toggleDetailEntryEnabled(entry.id)}><span/></button>
            </div>
            {expanded && <div className="worldbook-entry-details worldbook-entry-edit-fields">
              <label>条目名称<input value={entry.comment} onChange={(event) => updateDetailEntry(entry.id, { comment: event.target.value })} placeholder="未命名条目"/></label>
              <label>关键词<input value={entry.keys.join('、')} onChange={(event) => updateDetailEntry(entry.id, { keys: parseKeywords(event.target.value) })} placeholder="多个关键词用顿号或逗号分隔"/></label>
              <label>次关键词<input value={entry.secondaryKeys.join('、')} onChange={(event) => updateDetailEntry(entry.id, { secondaryKeys: parseKeywords(event.target.value) })} placeholder="可选"/></label>
              <label>条目内容<textarea value={entry.content} onChange={(event) => updateDetailEntry(entry.id, { content: event.target.value })} placeholder="输入条目内容" rows={5}/></label>
              <div className="worldbook-modal-pickers"><label>注入位置<select value={entry.position} onChange={(event) => updateDetailEntry(entry.id, { position: Number(event.target.value) })}>{injectionPositions.map((position) => <option key={position.value} value={position.value}>{position.label}</option>)}</select></label>{entry.position === 4 && <label>注入深度<input type="number" min="0" step="1" value={entry.depth} onChange={(event) => updateDetailEntry(entry.id, { depth: Math.max(0, Number(event.target.value) || 0) })}/></label>}</div>
              <div className="worldbook-entry-flags"><label><input type="checkbox" checked={entry.constant} onChange={(event) => updateDetailEntry(entry.id, event.target.checked ? { constant: true, selective: false } : { constant: false })}/>常驻注入</label><label><input type="checkbox" checked={entry.selective} onChange={(event) => updateDetailEntry(entry.id, event.target.checked ? { selective: true, constant: false } : { selective: false })}/>选择性触发</label></div>
              <label className="worldbook-entry-order">条目顺序<input type="number" min="1" step="1" value={entry.insertionOrder || index + 1} onChange={(event) => updateDetailEntry(entry.id, { insertionOrder: Math.max(1, Number(event.target.value) || 1) })}/></label>
              <div className="worldbook-entry-edit-actions"><button type="button" onClick={() => moveDetailEntry(entry.id, -1)} disabled={index === 0}>上移</button><button type="button" onClick={() => moveDetailEntry(entry.id, 1)} disabled={index === detailBook.entries.length - 1}>下移</button><button type="button" className="danger" onClick={() => deleteDetailEntry(entry)}>删除条目</button></div>
            </div>}
          </article>
        })}</div>
      </section>
    </div>}
    {draft && <div className="worldbook-modal-backdrop" onClick={() => setDraft(null)}><section className="worldbook-modal" onClick={(event) => event.stopPropagation()}><h2>{books.some((book) => book.id === draft.id) ? '编辑世界书' : '新建世界书'}</h2><label>世界书名称<input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="输入世界书名称"/></label><div className="worldbook-modal-pickers"><label>分类<select value={draft.section} onChange={(event) => { const nextSection = event.target.value as Section; setDraft({ ...draft, section: nextSection, category: '未分类' }) }}><option value="online">线上</option><option value="offline">线下</option></select></label><label>子分类<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}><option value="未分类">未分类</option>{categories[draft.section].map((category) => <option key={category} value={category}>{category}</option>)}</select></label></div><div className="worldbook-entry-section"><div className="worldbook-entry-section-heading"><strong>条目（{draft.entries.length}）</strong><button onClick={() => setEntryDraft(newEntry())}><Plus size={15}/>添加条目</button></div>{draft.entries.length === 0 ? <p className="worldbook-entry-empty">一个世界书可以包含多个条目。添加条目后可设置关键词和正文。</p> : draft.entries.map((entry) => { const expanded = expandedEntryIds.has(entry.id); return <div className={'worldbook-entry-row' + (expanded ? ' expanded' : '')} key={entry.id}><button type="button" className="worldbook-entry-summary" aria-expanded={expanded} onClick={() => toggleEntryExpanded(entry.id)}><span className="worldbook-entry-summary-main"><strong>{entry.comment || '未命名条目'}</strong><small>注入位置：{injectionPositionLabel(entry.position)}{entry.position === 4 ? ` · 深度 ${entry.depth}` : ''}</small></span><span className={'worldbook-entry-status' + (entry.enabled ? ' enabled' : '')}>{entry.enabled ? '启用' : '停用'}</span><span className={'worldbook-entry-chevron' + (expanded ? ' open' : '')}>›</span></button>{expanded && <div className="worldbook-entry-details"><small>关键词：{entry.keys.join('、') || '未设置'}{entry.secondaryKeys.length ? ` · 次关键词：${entry.secondaryKeys.join('、')}` : ''}</small><small>触发方式：{entry.constant ? '常驻' : entry.selective ? '选择性触发' : '关键词触发'}</small><p>{entry.content || '暂无内容'}</p></div>}<div className="worldbook-entry-row-actions"><button onClick={() => setEntryDraft({ ...entry })}>编辑</button><button className="danger" aria-label="删除条目" onClick={() => setDraft({ ...draft, entries: draft.entries.filter((item) => item.id !== entry.id) })}><Trash2 size={14}/></button></div></div> })}</div><footer><button onClick={() => setDraft(null)}>取消</button><button className="save" onClick={saveDraft}>保存世界书</button></footer></section></div>}
    {entryDraft && draft && <div className="worldbook-modal-backdrop worldbook-entry-backdrop" onClick={() => setEntryDraft(null)}><section className="worldbook-modal worldbook-entry-modal" onClick={(event) => event.stopPropagation()}><h2>{draft.entries.some((entry) => entry.id === entryDraft.id) ? '编辑条目' : '添加条目'}</h2><label>条目名称<input value={entryDraft.comment} onChange={(event) => setEntryDraft({ ...entryDraft, comment: event.target.value })} placeholder="例如：王都"/></label><label>关键词<input value={entryDraft.keys.join('、')} onChange={(event) => setEntryDraft({ ...entryDraft, keys: parseKeywords(event.target.value) })} placeholder="多个关键词用顿号或逗号分隔"/></label><label>次关键词<input value={entryDraft.secondaryKeys.join('、')} onChange={(event) => setEntryDraft({ ...entryDraft, secondaryKeys: parseKeywords(event.target.value) })} placeholder="可选"/></label><label>条目内容<textarea value={entryDraft.content} onChange={(event) => setEntryDraft({ ...entryDraft, content: event.target.value })} placeholder="输入这个条目的世界设定" rows={7}/></label><label>注入位置<select value={entryDraft.position} onChange={(event) => setEntryDraft({ ...entryDraft, position: Number(event.target.value) })}>{injectionPositions.map((position) => <option key={position.value} value={position.value}>{position.label}</option>)}</select></label>{entryDraft.position === 4 && <label>注入深度<input type="number" min="0" step="1" value={entryDraft.depth} onChange={(event) => setEntryDraft({ ...entryDraft, depth: Math.max(0, Number(event.target.value) || 0) })}/><small>0 表示靠近聊天记录底部；数值越大越靠前。</small></label>}<div className="worldbook-entry-toggle-group"><label className="worldbook-enabled-toggle"><input type="checkbox" checked={entryDraft.constant} onChange={(event) => setEntryDraft({ ...entryDraft, constant: event.target.checked })}/>常驻注入</label><small>开启后，此条目会在每次聊天时注入，不受关键词触发条件限制。</small></div><label className="worldbook-enabled-toggle"><input type="checkbox" checked={entryDraft.enabled} onChange={(event) => setEntryDraft({ ...entryDraft, enabled: event.target.checked })}/>启用此条目</label><footer><button onClick={() => setEntryDraft(null)}>取消</button><button className="save" onClick={saveEntry}>完成</button></footer></section></div>}
  </main>
}
