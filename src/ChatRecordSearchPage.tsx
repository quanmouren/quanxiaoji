import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Search, ChartNoAxesColumn, CalendarDays, ChevronRight } from 'lucide-react'
import { countChatLayers, formatRecordDate, messageDateKey, messageMatchesKind, type StoredChatMessage } from './chatRecordSearch'
import './ChatRecordSearchPage.css'

type Props = { characterName: string; messages: StoredChatMessage[]; loading: boolean; error: string; onBack: () => void; onOpenMessage: (messageId: string) => void }
type SearchView = 'home' | 'results' | 'dates' | 'stats'
type SearchCategory = 'all' | 'date' | 'image-video' | 'file' | 'link' | 'audio' | 'transaction' | 'mini-program' | 'channel' | 'contact' | 'location' | 'note' | 'shop' | 'gift' | 'sticker' | 'stats'
const categories: Array<{ id: SearchCategory; label: string }> = [
  { id: 'date', label: '日期' }, { id: 'image-video', label: '图片与视频' }, { id: 'file', label: '文件' },
  { id: 'link', label: '链接' }, { id: 'audio', label: '音乐与音频' }, { id: 'transaction', label: '交易' },
  { id: 'mini-program', label: '小程序' }, { id: 'channel', label: '视频号' }, { id: 'contact', label: '名片' },
  { id: 'location', label: '位置' }, { id: 'note', label: '笔记' }, { id: 'shop', label: '商品与小店' },
  { id: 'gift', label: '礼物' }, { id: 'sticker', label: '表情' }, { id: 'stats', label: '统计' },
]
const formatDateHeading = (key: string) => {
  const date = new Date(`${key}T12:00:00`)
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(date)
}
const matchesCategory = (message: StoredChatMessage, category: SearchCategory) => {
  if (category === 'all') return true
  if (category === 'image-video') return messageMatchesKind(message, 'image') || messageMatchesKind(message, 'video')
  if (category === 'file' || category === 'link') return messageMatchesKind(message, category)
  if (category === 'sticker') return /\[\[sticker:[^\]]+\]\]/i.test(message.content)
  return false
}

export default function ChatRecordSearchPage({ characterName, messages, loading, error, onBack, onOpenMessage }: Props) {
  const [view, setView] = useState<SearchView>('home')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<SearchCategory>('all')
  const [date, setDate] = useState<string | null>(null)
  const [calendarMonth, setCalendarMonth] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` })
  const [monthPickerOpen, setMonthPickerOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const calendarRef = useRef<HTMLElement>(null)
  const monthRefs = useRef(new Map<string, HTMLDivElement>())
  const dates = useMemo(() => {
    const counts = new Map<string, number>()
    messages.forEach((message) => { const key = messageDateKey(message); if (key) counts.set(key, (counts.get(key) ?? 0) + 1) })
    return [...counts].sort(([a], [b]) => b.localeCompare(a))
  }, [messages])
  const datesByMonth = useMemo(() => {
    const counts = new Map<string, number>()
    for (const [day, count] of dates) counts.set(day.slice(0, 7), count)
    return counts
  }, [dates])
  const calendarMonths = useMemo(() => {
    const now = new Date()
    const current = new Date(now.getFullYear(), now.getMonth(), 1)
    const firstDate = dates.length ? new Date(`${dates[dates.length - 1][0]}T12:00:00`) : current
    const first = new Date(firstDate.getFullYear(), firstDate.getMonth(), 1)
    const months: string[] = []
    for (const cursor = new Date(first); cursor <= current; cursor.setMonth(cursor.getMonth() + 1)) months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`)
    return months.length ? months : [`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`]
  }, [dates])
  useEffect(() => {
    if (view !== 'dates') return
    const latestMonth = calendarMonths[calendarMonths.length - 1]
    setCalendarMonth(latestMonth)
    requestAnimationFrame(() => monthRefs.current.get(latestMonth)?.scrollIntoView({ block: 'end' }))
  }, [calendarMonths, view])
  const results = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return messages.filter((message) => {
      if (message.error || !message.content.trim() || !matchesCategory(message, category)) return false
      if (date && messageDateKey(message) !== date) return false
      if (term && !`${message.content}\n${message.translation ?? ''}`.toLocaleLowerCase().includes(term)) return false
      return true
    }).reverse()
  }, [category, date, messages, query])
  const beginCategorySearch = (selected: SearchCategory) => {
    if (selected === 'date') { setView('dates'); return }
    if (selected === 'stats') { setView('stats'); return }
    setCategory(selected)
    setView('results')
  }
  const title = view === 'dates' ? '按日期查找' : view === 'stats' ? '聊天统计' : '查找聊天记录'
  const calendarMonthLabel = (() => { const [year, month] = calendarMonth.split('-'); return `${year} 年 ${Number(month)} 月` })()
  const scrollToMonth = (value: string) => {
    if (!calendarMonths.includes(value)) return
    setCalendarMonth(value)
    setMonthPickerOpen(false)
    monthRefs.current.get(value)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return <main className="app-shell"><div className={'phone chat-record-phone' + (view === 'dates' ? ' is-date-view' : '')} data-status-bar-color="#eeeeee" data-status-bar-transparent="true">
    {view === 'home' || view === 'results' ? <>
      <header className="chat-record-search-header">
        <label className="chat-record-search-box"><Search size={23}/><input ref={inputRef} value={query} onFocus={() => setView('results')} onChange={(event) => { setQuery(event.target.value); setView('results') }} placeholder="搜索" aria-label="搜索聊天内容"/>{query && <button type="button" aria-label="清除搜索" onClick={() => { setQuery(''); inputRef.current?.focus() }}>×</button>}</label>
        <button type="button" className="chat-record-cancel" onClick={onBack}>取消</button>
      </header>
      {view === 'home' ? <section className="chat-record-discovery">
        <h1>搜索指定内容</h1>
        <div className="chat-record-category-grid">{categories.map((item) => <button type="button" key={item.id} onClick={() => beginCategorySearch(item.id)}>{item.label}</button>)}</div>
      </section> : <>
        <section className="chat-record-search-tools">
          <button type="button" className={'chat-record-date-button' + (date ? ' selected' : '')} onClick={() => setView('dates')}><CalendarDays size={17}/><span>{date ? formatDateHeading(date) : '按日期查找'}</span><ChevronRight size={17}/></button>
          {(query || date || category !== 'all') && <button type="button" className="chat-record-clear-filters" onClick={() => { setQuery(''); setDate(null); setCategory('all'); setView('home') }}>清除筛选</button>}
        </section>
        <section className="chat-record-results">
          <div className="chat-record-result-count">{date ? formatDateHeading(date) : '搜索结果'} · {loading ? '读取中…' : `${results.length} 条`}</div>
          {error ? <div className="chat-record-state">{error}</div> : loading ? <div className="chat-record-state">正在读取聊天记录…</div> : results.length ? results.map((message) => <button type="button" className="chat-record-result" key={message.id} onClick={() => onOpenMessage(message.id)}><span className={'chat-record-sender' + (message.role === 'user' ? ' user' : '')}>{message.role === 'user' ? '我' : characterName}</span><span className="chat-record-result-content">{message.content.replace(/\[\[sticker:([^\]]+)\]\]/g, '[表情包]')}{message.translation && <small>翻译：{message.translation}</small>}</span><time>{formatRecordDate(message)}</time></button>) : <div className="chat-record-state">没有符合条件的聊天记录</div>}
        </section>
        <button type="button" className="chat-record-stats-entry" onClick={() => setView('stats')}><span><ChartNoAxesColumn size={19}/><strong>聊天统计</strong></span><span>查看与{characterName}的聊天层数<ChevronRight size={18}/></span></button>
      </>}
    </> : <>
      <header className={'chat-record-subpage-header' + (view === 'dates' ? ' date-header' : '')}><button type="button" aria-label="返回" onClick={() => setView('results')}><ArrowLeft size={22}/></button><strong>{title}</strong><span/></header>
      {view === 'dates' && <>
        <div className="chat-record-calendar-monthbar"><button type="button" onClick={() => setMonthPickerOpen((open) => !open)}>{calendarMonthLabel}<ChevronRight size={17}/></button>{monthPickerOpen && <select aria-label="选择年月" value={calendarMonth} onChange={(event) => scrollToMonth(event.target.value)}>{calendarMonths.map((month) => <option key={month} value={month}>{month.replace('-', ' 年 ')} 月</option>)}</select>}</div>
        <div className="chat-record-weekdays">{'日一二三四五六'.split('').map((day) => <span key={day}>{day}</span>)}</div>
        <section className="chat-record-calendar" ref={calendarRef} onScroll={() => {
          const container = calendarRef.current
          if (!container) return
          const top = container.getBoundingClientRect().top
          const visible = calendarMonths.map((month) => ({ month, node: monthRefs.current.get(month) })).filter((item): item is { month: string; node: HTMLDivElement } => Boolean(item.node)).find((item) => item.node.getBoundingClientRect().bottom > top + 10)
          if (visible && visible.month !== calendarMonth) setCalendarMonth(visible.month)
        }}>
          {calendarMonths.map((monthKey) => {
            const [year, month] = monthKey.split('-').map(Number)
            const daysInMonth = new Date(year, month, 0).getDate()
            const offset = new Date(year, month - 1, 1).getDay()
            const today = new Date()
            return <div className="chat-record-calendar-month" key={monthKey} ref={(node) => { if (node) monthRefs.current.set(monthKey, node) }}>
              <h2>{year}年{month}月</h2>
              <div className="chat-record-calendar-grid">{Array.from({ length: offset }, (_, index) => <span className="empty" key={`empty-${monthKey}-${index}`}/>)}{Array.from({ length: daysInMonth }, (_, index) => {
                const day = index + 1
                const key = `${monthKey}-${String(day).padStart(2, '0')}`
                const hasMessages = (datesByMonth.get(monthKey) ?? 0) > 0 && dates.some(([dateKey]) => dateKey === key)
                const isToday = today.getFullYear() === year && today.getMonth() + 1 === month && today.getDate() === day
                return <button type="button" key={key} disabled={!hasMessages} className={(hasMessages ? 'has-messages' : '') + (isToday ? ' today' : '')} aria-label={`${formatDateHeading(key)}${hasMessages ? `，${dates.find(([dateKey]) => dateKey === key)?.[1] ?? 0} 条消息` : '，无聊天记录'}`} onClick={() => { if (!hasMessages) return; setDate(key); setCategory('all'); setView('results') }}><span>{day}</span>{isToday && <small>今天</small>}</button>
              })}</div>
            </div>
          })}
        </section>
      </>}
      {view === 'stats' && <section className="chat-record-stats"><div className="chat-record-round-count"><strong>{countChatLayers(messages)}</strong><span>层</span></div><p>总计聊天层数</p><small>统计口径：每条有效聊天消息计为一层；连续发送的多条消息分别计数。错误提示和空消息不计入。</small></section>}
    </>}
  </div></main>
}
