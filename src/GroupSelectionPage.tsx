import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bot, Check, Search, User } from 'lucide-react'
import { getRoleDisplayName, type ChatTarget } from './ChatHome'
import defaultAvatar from './assets/Default avatar.png'
import './GroupSelectionPage.css'

type Props = { friends: ChatTarget[]; onBack: () => void; onComplete: (group: ChatTarget) => boolean }

async function makeGroupAvatar(members: ChatTarget[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 192
  canvas.height = 192
  const context = canvas.getContext('2d')
  if (!context) return ''
  context.fillStyle = '#e9e9ed'
  context.fillRect(0, 0, canvas.width, canvas.height)
  const gap = 4
  const tile = (canvas.width - gap * 4) / 3
  const colors = ['#8c83d9', '#74a9df', '#75bb91', '#df9b80', '#bd83c9', '#7dbbc2', '#d1a45f', '#8997c1', '#ba8d8d']
  await Promise.all(members.slice(0, 9).map(async (member, index) => {
    const x = gap + index % 3 * (tile + gap)
    const y = gap + Math.floor(index / 3) * (tile + gap)
    if (member.photo) {
      try {
        const image = new Image()
        image.src = member.photo
        await image.decode()
        context.drawImage(image, x, y, tile, tile)
        return
      } catch { /* Render a name tile when a saved avatar cannot be decoded. */ }
    }
    context.fillStyle = colors[index % colors.length]
    context.fillRect(x, y, tile, tile)
    context.fillStyle = '#fff'
    context.font = 'bold 30px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(member.name.slice(0, 1) || '友', x + tile / 2, y + tile / 2)
  }))
  return canvas.toDataURL('image/jpeg', 0.86)
}

function memberAvatar(member: ChatTarget, size = 42) {
  return <span className="group-select-avatar" style={{ width: size, height: size, flexBasis: size }}>
    {member.photo ? <img src={member.photo} alt=""/> : member.id === 'mira' ? <Bot size={20}/> : <User size={18}/>}
  </span>
}

export default function GroupSelectionPage({ friends, onBack, onComplete }: Props) {
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const longPressTimer = useRef<number | null>(null)
  const longPressHandled = useRef(false)
  const filteredFriends = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return normalized ? friends.filter((friend) => friend.name.toLocaleLowerCase().includes(normalized)) : friends
  }, [friends, query])
  const selectedFriends = selectedIds.flatMap((id) => {
    const friend = friends.find((item) => item.id === id)
    return friend ? [friend] : []
  })
  const toggle = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const finish = async () => {
    if (!selectedFriends.length || creating) return
    setCreating(true)
    const groupId = globalThis.crypto?.randomUUID?.() ?? `group-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const currentUser: ChatTarget = {
      id: 'current-user',
      name: localStorage.getItem('mira-profile-nickname')?.trim() || 'User',
      photo: localStorage.getItem('mira-user-avatar') || defaultAvatar,
    }
    const groupMembers = [...selectedFriends, currentUser]
    const name = groupMembers.map(getRoleDisplayName).join('、')
    const photo = await makeGroupAvatar(groupMembers)
    const group: ChatTarget = {
      id: groupId,
      groupId,
      type: 'group',
      name,
      photo,
      createdAt: Date.now(),
      unreadCount: 0,
      members: groupMembers.map((member) => ({ id: member.id, name: getRoleDisplayName(member), ...(member.nickname ? { nickname: member.nickname } : {}), ...(member.realName ? { realName: member.realName } : {}), ...(member.note ? { note: member.note } : {}), photo: member.photo, emojiGroupIds: member.emojiGroupIds })),
    }
    window.setTimeout(() => {
      if (!onComplete(group)) setCreating(false)
    }, 350)
  }

  return <main className="app-shell"><div className="phone chat-home-phone group-selection-phone">
    <header className="wx-header group-select-header">
      <button className="group-select-back" type="button" aria-label="返回消息列表" onClick={onBack}><ArrowLeft size={22}/></button>
      <strong>发起群聊</strong>
      <button className="group-select-finish" type="button" disabled={!selectedIds.length || creating} onClick={() => { void finish() }}><span>完成（{selectedIds.length}）</span></button>
    </header>
    <section className="group-select-content">
      <label className="wx-search group-select-search"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索" aria-label="搜索好友昵称"/></label>
      <div className="group-select-list">{filteredFriends.map((friend) => {
        const checked = selectedIds.includes(friend.id)
        return <button type="button" className="group-select-row" key={friend.id} onPointerDown={() => { longPressHandled.current = false; longPressTimer.current = window.setTimeout(() => { longPressHandled.current = true; toggle(friend.id) }, 550) }} onPointerUp={() => { if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current); longPressTimer.current = null }} onPointerLeave={() => { if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current); longPressTimer.current = null }} onPointerCancel={() => { if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current); longPressTimer.current = null }} onContextMenu={(event) => event.preventDefault()} onClick={() => { if (longPressHandled.current) { longPressHandled.current = false; return } toggle(friend.id) }} aria-pressed={checked}>
          <span className={'group-select-check' + (checked ? ' checked' : '')}>{checked && <Check size={15} strokeWidth={3}/>}</span>
          {memberAvatar(friend)}
          <strong>{getRoleDisplayName(friend)}</strong>
        </button>
      })}{!filteredFriends.length && <div className="group-select-empty">没有找到匹配的联系人</div>}</div>
      {!!selectedFriends.length && <div className="group-selected-strip" aria-label="已选好友">
        {selectedFriends.map((friend) => <div className="group-selected-item" key={friend.id}>{memberAvatar(friend, 42)}<span>{getRoleDisplayName(friend)}</span></div>)}
      </div>}
    </section>
    {creating && <div className="group-create-loading"><span className="group-create-spinner"/><strong>正在创建群聊…</strong></div>}
  </div></main>
}
