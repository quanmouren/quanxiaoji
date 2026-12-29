import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, ChevronRight, Heart, MoreVertical, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react'
import { pinyin } from 'pinyin-pro'
import contactsSettingsIcon from './assets/zm-txl-sz.svg'
import defaultContactAvatar from './assets/zm-txl-tx.png'
import activeContactAvatar from './assets/zm-txl-tx-active.png'
import contactCallIcon from './assets/lxrxq-bh.png'
import contactMessageIcon from './assets/lxrxq-fxx.png'
import contactVideoIcon from './assets/lxrxq-spth.png'
import './DeviceContactsApp.css'

type ContactExtra = { label: string; value: string }
type DeviceContact = { id: string; name: string; phone: string; phoneIsIdentity?: boolean; email?: string; workPhone?: string; group?: string; extras?: ContactExtra[]; favorite?: boolean; source?: 'wechat'; sourceRoleId?: string; sillyTavernCard?: boolean }
type ContactDraft = { name: string; phone: string; email: string; workPhone: string; group: string; extras: ContactExtra[] }
type ContactsTab = '通话' | '联系人' | '营业厅'
const CONTACTS_KEY = 'miru-device-contacts-v1'
const WECHAT_FAVORITES_KEY = 'miru-device-contacts-wechat-favorites-v1'
const WECHAT_OVERRIDES_KEY = 'miru-device-contacts-wechat-overrides-v1'
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

function loadDeviceContacts(): DeviceContact[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CONTACTS_KEY) ?? '[]') as unknown
    return Array.isArray(saved) ? saved.filter((item): item is DeviceContact => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.phone === 'string')) : []
  } catch { return [] }
}

function loadWechatContacts(): DeviceContact[] {
  try {
    const roles = JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as unknown
    if (!Array.isArray(roles)) return []
    const overrides = JSON.parse(localStorage.getItem(WECHAT_OVERRIDES_KEY) ?? '{}') as Record<string, Partial<DeviceContact>>
    return roles.flatMap((value) => {
      if (!value || typeof value !== 'object') return []
      const role = value as { id?: unknown; name?: unknown; phone?: unknown; sillyTavernCard?: unknown }
      if (typeof role.id !== 'string' || typeof role.name !== 'string' || !role.name.trim()) return []
      const id = `wechat-role-${role.id}`
      const override = overrides[id]
      return [{ id, sourceRoleId: role.id, sillyTavernCard: role.sillyTavernCard === true, name: typeof override?.name === 'string' && override.name.trim() ? override.name.trim() : role.name.trim(), phone: typeof override?.phone === 'string' ? override.phone : typeof role.phone === 'string' ? role.phone : '', phoneIsIdentity: override?.phoneIsIdentity, email: override?.email, workPhone: override?.workPhone, group: override?.group, extras: override?.extras, source: 'wechat' as const }]
    })
  } catch { return [] }
}

function loadWechatFavoriteIds(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(WECHAT_FAVORITES_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [])
  } catch { return new Set() }
}

function initialOf(name: string) {
  const first = pinyin(name.trim().slice(0, 1), { pattern: 'first', toneType: 'none' }).toUpperCase()
  return /^[A-Z]$/.test(first) ? first : '#'
}

function formatContactNumber(phone: string) {
  return /^\d{11}$/.test(phone) ? `${phone.slice(0, 3)} ${phone.slice(3, 7)} ${phone.slice(7)}` : phone
}

function makeUniqueContactNumber(used: Set<string>) {
  let number = ''
  do { number = `1${Math.floor(3000000000 + Math.random() * 7000000000)}` } while (used.has(number))
  return number
}

function DeviceAvatar() {
  return <img className="device-contact-avatar" src={defaultContactAvatar} alt=""/>
}

export default function DeviceContactsApp({ onBack }: { onBack: () => void }) {
  const [contacts, setContacts] = useState<DeviceContact[]>(loadDeviceContacts)
  const [wechatContacts, setWechatContacts] = useState<DeviceContact[]>(loadWechatContacts)
  const [wechatFavoriteIds, setWechatFavoriteIds] = useState<Set<string>>(loadWechatFavoriteIds)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<ContactsTab>('联系人')
  const [descending, setDescending] = useState(false)
  const [titleCollapsed, setTitleCollapsed] = useState(false)
  const [selectedContact, setSelectedContact] = useState<DeviceContact | null>(null)
  const [editDraft, setEditDraft] = useState<ContactDraft | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const indexPointerId = useRef<number | null>(null)
  useEffect(() => {
    const refresh = () => {
      setWechatContacts(loadWechatContacts())
      setContacts(loadDeviceContacts())
      setWechatFavoriteIds(loadWechatFavoriteIds())
    }
    window.addEventListener('mira-role-updated', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('mira-role-updated', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  useEffect(() => {
    const used = new Set<string>()
    let contactsChanged = false
    const nextContacts = contacts.map((contact) => {
      const phone = contact.phoneIsIdentity && /^\d{11}$/.test(contact.phone) && !used.has(contact.phone) ? contact.phone : makeUniqueContactNumber(used)
      used.add(phone)
      if (phone === contact.phone && contact.phoneIsIdentity) return contact
      contactsChanged = true
      return { ...contact, phone, phoneIsIdentity: true }
    })
    let wechatChanged = false
    const nextWechatContacts = wechatContacts.map((contact) => {
      const phone = contact.phoneIsIdentity && /^\d{11}$/.test(contact.phone) && !used.has(contact.phone) ? contact.phone : makeUniqueContactNumber(used)
      used.add(phone)
      if (phone === contact.phone && contact.phoneIsIdentity) return contact
      wechatChanged = true
      return { ...contact, phone, phoneIsIdentity: true }
    })
    if (contactsChanged) {
      setContacts(nextContacts)
      localStorage.setItem(CONTACTS_KEY, JSON.stringify(nextContacts))
    }
    if (wechatChanged) {
      setWechatContacts(nextWechatContacts)
      try {
        const stored = JSON.parse(localStorage.getItem(WECHAT_OVERRIDES_KEY) ?? '{}') as Record<string, Partial<DeviceContact>>
        const updated = { ...stored }
        for (const contact of nextWechatContacts) updated[contact.id] = { ...updated[contact.id], phone: contact.phone }
        localStorage.setItem(WECHAT_OVERRIDES_KEY, JSON.stringify(updated))
      } catch { /* Keep the generated number in memory if local storage is temporarily unavailable. */ }
    }
  }, [contacts, wechatContacts])
  const allContacts = useMemo(() => [...contacts, ...wechatContacts.map((contact) => ({ ...contact, favorite: wechatFavoriteIds.has(contact.id) }))], [contacts, wechatContacts, wechatFavoriteIds])
  const filteredContacts = useMemo(() => allContacts
    .filter((contact) => `${contact.name} ${contact.phone}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => {
      const result = pinyin(a.name, { toneType: 'none' }).localeCompare(pinyin(b.name, { toneType: 'none' }), 'zh-CN')
      return descending ? -result : result
    }), [allContacts, query, descending])
  const groups = useMemo(() => {
    const grouped = new Map<string, DeviceContact[]>()
    for (const contact of filteredContacts) {
      const initial = initialOf(contact.name)
      grouped.set(initial, [...(grouped.get(initial) ?? []), contact])
    }
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b) * (descending ? -1 : 1))
  }, [filteredContacts, descending])
  const favorites = filteredContacts.filter((contact) => contact.favorite)
  const canDeleteSelectedContact = Boolean(selectedContact && (selectedContact.source !== 'wechat' || selectedContact.sillyTavernCard))

  const saveContacts = (next: DeviceContact[]) => {
    setContacts(next)
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(next))
  }
  const addContact = () => {
    const name = window.prompt('输入联系人姓名')?.trim()
    if (!name) return
    const used = new Set(allContacts.map((contact) => contact.phone))
    const phone = makeUniqueContactNumber(used)
    saveContacts([...contacts, { id: `device-contact-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, phone, phoneIsIdentity: true }])
  }
  const toggleFavorite = (contact: DeviceContact) => {
    const favorite = !contact.favorite
    if (contact.source === 'wechat') {
      setWechatFavoriteIds((current) => {
        const next = new Set(current)
        if (favorite) next.add(contact.id)
        else next.delete(contact.id)
        localStorage.setItem(WECHAT_FAVORITES_KEY, JSON.stringify([...next]))
        return next
      })
    } else {
      saveContacts(contacts.map((item) => item.id === contact.id ? { ...item, favorite } : item))
    }
    setSelectedContact((current) => current?.id === contact.id ? { ...current, favorite } : current)
  }
  const openEdit = (contact: DeviceContact) => { setEditDraft({ name: contact.name, phone: contact.phone, email: contact.email ?? '', workPhone: contact.workPhone ?? '', group: contact.group ?? '', extras: contact.extras ?? [] }); setMoreOpen(false) }
  const saveContactEdit = () => {
    if (!selectedContact || !editDraft) return
    const name = editDraft.name.trim()
    if (!name) { window.alert('联系人姓名不能为空'); return }
    if (selectedContact.source === 'wechat') {
      try {
        const stored = JSON.parse(localStorage.getItem(WECHAT_OVERRIDES_KEY) ?? '{}') as Record<string, Partial<DeviceContact>>
        const updatedFields = { name, phone: editDraft.phone.trim(), phoneIsIdentity: true, email: editDraft.email.trim(), workPhone: editDraft.workPhone.trim(), group: editDraft.group.trim(), extras: editDraft.extras }
        localStorage.setItem(WECHAT_OVERRIDES_KEY, JSON.stringify({ ...stored, [selectedContact.id]: updatedFields }))
        const updated = { ...selectedContact, ...updatedFields }
        setWechatContacts(loadWechatContacts())
        setSelectedContact(updated)
      } catch { window.alert('保存失败，请检查设备存储空间后重试'); return }
    } else {
      const updated = { ...selectedContact, name, phone: editDraft.phone.trim(), phoneIsIdentity: true, email: editDraft.email.trim(), workPhone: editDraft.workPhone.trim(), group: editDraft.group.trim(), extras: editDraft.extras }
      saveContacts(contacts.map((item) => item.id === updated.id ? updated : item))
      setSelectedContact(updated)
    }
    setEditDraft(null)
  }
  const deleteSelectedContact = () => {
    if (!selectedContact || (selectedContact.source === 'wechat' && !selectedContact.sillyTavernCard)) return
    const isWechatRole = selectedContact.source === 'wechat'
    const confirmation = isWechatRole
      ? `删除“${selectedContact.name}”角色卡？该角色会从微信和通讯录的角色列表移除，已有剧情及聊天记录会保留。`
      : `删除联系人“${selectedContact.name}”？`
    if (!window.confirm(confirmation)) return
    if (isWechatRole) {
      try {
        const roleId = selectedContact.sourceRoleId
        if (!roleId) throw new Error('找不到对应的微信角色资料')
        const roles = JSON.parse(localStorage.getItem('mira-custom-roles') ?? '[]') as Array<{ id?: string }>
        localStorage.setItem('mira-custom-roles', JSON.stringify(roles.filter((role) => role.id !== roleId)))
        const overrides = JSON.parse(localStorage.getItem(WECHAT_OVERRIDES_KEY) ?? '{}') as Record<string, unknown>
        delete overrides[selectedContact.id]
        localStorage.setItem(WECHAT_OVERRIDES_KEY, JSON.stringify(overrides))
        const nextFavorites = new Set(wechatFavoriteIds)
        nextFavorites.delete(selectedContact.id)
        localStorage.setItem(WECHAT_FAVORITES_KEY, JSON.stringify([...nextFavorites]))
        setWechatFavoriteIds(nextFavorites)
        setWechatContacts(loadWechatContacts())
        window.dispatchEvent(new CustomEvent('mira-role-updated', { detail: { id: roleId, deleted: true } }))
      } catch (cause) {
        window.alert(cause instanceof Error ? `删除失败：${cause.message}` : '删除角色卡失败，请检查设备存储空间后重试')
        return
      }
    } else removeContact(selectedContact.id)
    setSelectedContact(null)
    setMoreOpen(false)
  }
  const openActionNotice = (action: string) => window.alert(`${action}功能暂不可用`)
  const removeContact = (id: string) => saveContacts(contacts.filter((contact) => contact.id !== id))
  const scrollToLetter = (letter: string) => {
    const target = letter === '♥'
      ? document.getElementById('device-contacts-favorites')
      : document.getElementById(`device-contacts-letter-${letter}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const selectIndexAt = (clientY: number, element: HTMLElement) => {
    const bounds = element.getBoundingClientRect()
    const letters = ['♥', ...alphabet, '#']
    const index = Math.min(letters.length - 1, Math.max(0, Math.floor((clientY - bounds.top) / bounds.height * letters.length)))
    scrollToLetter(letters[index])
  }

  return <main className={'phone device-contacts-phone' + (selectedContact ? ' has-detail' : '')}>
    {selectedContact ? <>
      <header className="device-contact-detail-header">
        <button type="button" aria-label="返回联系人列表" onClick={() => { setSelectedContact(null); setMoreOpen(false) }}><ArrowLeft size={27}/></button>
        <div/>
        <button type="button" aria-label={selectedContact.favorite ? '取消收藏' : '收藏联系人'} onClick={() => toggleFavorite(selectedContact)}><Heart size={25} fill={selectedContact.favorite ? '#f34253' : 'none'} color={selectedContact.favorite ? '#f34253' : 'currentColor'}/></button>
        <button type="button" aria-label="编辑联系人" onClick={() => openEdit(selectedContact)}><Pencil size={24}/></button>
        <button type="button" aria-label="更多操作" onClick={() => setMoreOpen((value) => !value)}><MoreVertical size={25}/></button>
        {moreOpen && <div className="device-contact-more-menu"><button type="button" onClick={() => { void navigator.clipboard?.writeText(selectedContact.name).then(() => window.alert('已复制联系人姓名')).catch(() => window.alert('复制失败，请手动选择姓名')); setMoreOpen(false) }}>复制联系人姓名</button></div>}
      </header>
      <div className="device-contact-detail-scroll">
        <section className="device-contact-profile"><DeviceAvatar/><h1>{selectedContact.name}</h1></section>
        <section className="device-contact-info-card">
          <div className="device-contact-phone-row"><div><strong>{selectedContact.phone ? formatContactNumber(selectedContact.phone) : '未添加电话号码'}</strong><small>手机　|　{selectedContact.source === 'wechat' ? '微信同步联系人' : '通讯录联系人'}</small></div><button type="button" aria-label="拨打电话" onClick={() => openActionNotice('拨打电话')}><img className="device-contact-action-icon" src={contactCallIcon} alt=""/></button><button type="button" aria-label="发送消息" onClick={() => openActionNotice('发送消息')}><img className="device-contact-action-icon" src={contactMessageIcon} alt=""/></button></div>
          <button type="button" className="device-contact-video-row" onClick={() => openActionNotice('视频通话')}><strong>视频通话</strong><span><img className="device-contact-action-icon" src={contactVideoIcon} alt=""/></span></button>
        </section>
        <section className="device-contact-call-history"><h2>通话记录</h2><div className="device-contact-call-history-card"><div className="device-contact-call-empty">暂无通话记录</div></div></section>
        {canDeleteSelectedContact && <button type="button" className="device-contact-delete-bottom" onClick={deleteSelectedContact}><Trash2 size={18}/>{selectedContact.source === 'wechat' ? '删除角色卡' : '删除联系人'}</button>}
      </div>
      {editDraft && <section className="device-contact-editor" aria-label="编辑联系人">
        <header className="device-contact-editor-header"><button type="button" aria-label="取消编辑" onClick={() => setEditDraft(null)}><X size={30}/></button><h1>编辑联系人</h1><button type="button" aria-label="保存联系人" onClick={saveContactEdit}><Check size={32}/></button></header>
        <div className="device-contact-editor-scroll"><div className="device-contact-editor-avatar"><DeviceAvatar/></div>
          <label className="device-contact-editor-name"><input autoFocus placeholder="姓名" value={editDraft.name} onChange={(event) => setEditDraft((current) => current ? { ...current, name: event.target.value } : current)}/><ChevronDown size={22}/></label>
          <section className="device-contact-editor-card"><label>手机 <ChevronDown size={20}/></label><input type="tel" placeholder="电话" value={editDraft.phone} onChange={(event) => setEditDraft((current) => current ? { ...current, phone: event.target.value } : current)}/>{editDraft.workPhone && <input type="tel" placeholder="其他电话" value={editDraft.workPhone} onChange={(event) => setEditDraft((current) => current ? { ...current, workPhone: event.target.value } : current)}/>}</section>
          <section className="device-contact-editor-card"><label>工作 <ChevronDown size={20}/></label><input type="email" placeholder="邮件" value={editDraft.email} onChange={(event) => setEditDraft((current) => current ? { ...current, email: event.target.value } : current)}/></section>
          <button type="button" className="device-contact-editor-group" onClick={() => { const group = window.prompt('输入群组名称', editDraft.group); if (group !== null) setEditDraft((current) => current ? { ...current, group } : current) }}><span>群组名称{editDraft.group ? `　${editDraft.group}` : ''}</span><ChevronRight size={23}/></button>
          {editDraft.extras.map((field, index) => <section className="device-contact-editor-card" key={`${field.label}-${index}`}><label>{field.label}<ChevronDown size={20}/></label><input value={field.value} placeholder={field.label} onChange={(event) => setEditDraft((current) => current ? { ...current, extras: current.extras.map((item, i) => i === index ? { ...item, value: event.target.value } : item) } : current)}/></section>)}
          <button type="button" className="device-contact-editor-add" onClick={() => { const label = window.prompt('输入新增项目名称'); if (!label?.trim()) return; setEditDraft((current) => current ? { ...current, extras: [...current.extras, { label: label.trim(), value: '' }] } : current) }}>添加更多项</button>
          {selectedContact.source === 'wechat' && <p className="device-contact-editor-note">微信同步联系人：修改仅保存在通讯录，不会更改微信角色资料或聊天记录。</p>}
        </div>
      </section>}
    </> : <>
      <header className={`device-contacts-header${titleCollapsed ? ' is-collapsed' : ''}`}><button type="button" className="device-contacts-back" aria-label="返回桌面" onClick={onBack}/><strong>联系人</strong><button type="button" aria-label="联系人设置" onClick={() => setDescending((value) => !value)}><img className="device-contacts-settings-icon" src={contactsSettingsIcon} alt=""/></button></header>
      <div className="device-contacts-list" ref={listRef} onScroll={(event) => setTitleCollapsed(event.currentTarget.scrollTop > 60)}>
        <h1 className="device-contacts-large-title">联系人</h1>
        <label className="device-contacts-search"><Search size={20}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索"/></label>
        <div className="device-contacts-filter"><button type="button" onClick={() => setDescending((value) => !value)}>所有联系人</button></div>
        <section className="device-contacts-shortcuts">
          <button type="button" className="device-contact-row device-contact-shortcut"><DeviceAvatar/><strong>我的名片</strong></button>
          <button type="button" className="device-contact-row device-contact-shortcut"><DeviceAvatar/><strong>我的群组</strong></button>
        </section>
        {favorites.length > 0 && <section id="device-contacts-favorites" className="device-contacts-group"><h2>收藏</h2>{favorites.map((contact) => <button type="button" className="device-contact-row" key={`favorite-${contact.id}`} onClick={() => setSelectedContact(contact)}><DeviceAvatar/><strong>{contact.name}</strong></button>)}</section>}
        {groups.map(([letter, letterContacts]) => <section id={`device-contacts-letter-${letter}`} className="device-contacts-group" key={letter}><h2>{letter}</h2>{letterContacts.map((contact) => <div className="device-contact-row device-contact-row-clickable" role="button" tabIndex={0} key={contact.id} onClick={() => setSelectedContact(contact)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedContact(contact) } }}><DeviceAvatar/><span className="device-contact-details"><strong>{contact.name}</strong></span></div>)}</section>)}
        {filteredContacts.length === 0 && <div className="device-contacts-empty"><DeviceAvatar/><strong>{query ? '没有找到联系人' : '暂无联系人'}</strong><span>{query ? '试试其他姓名或电话号码' : '点击右下角“+”添加联系人'}</span></div>}
      </div>
      <div className="device-contacts-alphabet" role="navigation" aria-label="按首字母跳转" onPointerDown={(event) => { indexPointerId.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); selectIndexAt(event.clientY, event.currentTarget) }} onPointerMove={(event) => { if (indexPointerId.current === event.pointerId) selectIndexAt(event.clientY, event.currentTarget) }} onPointerUp={(event) => { indexPointerId.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { indexPointerId.current = null }}><button type="button" aria-label="收藏联系人" onClick={() => scrollToLetter('♥')}>♥</button>{alphabet.map((letter) => <button type="button" key={letter} aria-label={`跳转到${letter}`} onClick={() => scrollToLetter(letter)}>{letter}</button>)}<button type="button" onClick={() => scrollToLetter('#')}>#</button></div>
      <button type="button" className="device-contacts-add" aria-label="新增联系人" onClick={addContact}><Plus size={36} strokeWidth={2.5} strokeLinecap="square"/></button>
      <nav className="device-contacts-bottom-nav" aria-label="联系人应用导航">{(['通话', '联系人', '营业厅'] as const).map((name) => <button type="button" key={name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>{name === '联系人' ? <img className="device-contacts-tab-contact-icon" src={tab === name ? activeContactAvatar : defaultContactAvatar} alt=""/> : name === '通话' ? <span className="device-contacts-dial-icon" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index}/>)}</span> : <Star size={28} fill="currentColor"/>}<span>{name}</span></button>)}</nav>
      {tab !== '联系人' && <div className="device-contacts-tab-placeholder"><strong>{tab}</strong><span>此页面暂不可用</span></div>}
    </>}
  </main>
}
