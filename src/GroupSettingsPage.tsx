import { useState } from 'react'
import { User, X } from 'lucide-react'
import { getRoleDisplayName, type ChatTarget } from './ChatHome'
import returnIcon from './assets/lts-return.png'
import addMemberIcon from './assets/qunliao-zengjia.png'
import removeMemberIcon from './assets/qunliao-yuchu.png'
import './GroupSettingsPage.css'

type Props = { group: ChatTarget; contacts: ChatTarget[]; onBack: () => void; onClearChat: () => void; onRename: (name: string) => boolean; onMembersChange: (members: ChatTarget[]) => boolean }

export default function GroupSettingsPage({ group, contacts, onBack, onClearChat, onRename, onMembersChange }: Props) {
  const members = group.members ?? []
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(group.name)
  const [memberMode, setMemberMode] = useState<'add' | 'remove' | null>(null)
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const availableContacts = contacts.filter((contact) => !members.some((member) => member.id === contact.id) && contact.id !== 'current-user')
  const removableMembers = members.filter((member) => member.id !== 'current-user')
  const clear = () => {
    if (window.confirm('确定清空该群聊的聊天记录吗？')) onClearChat()
  }
  const saveName = () => {
    const name = draftName.trim()
    if (!name) { window.alert('群聊名称不能为空'); return }
    if (onRename(name)) setEditingName(false)
  }
  const openMemberPicker = (mode: 'add' | 'remove') => {
    setSelectedMemberIds([])
    setMemberMode(mode)
  }
  const toggleMember = (id: string) => setSelectedMemberIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const saveMembers = () => {
    if (!selectedMemberIds.length) return
    const nextMembers = memberMode === 'add'
      ? [...members, ...availableContacts.filter((contact) => selectedMemberIds.includes(contact.id))]
      : members.filter((member) => member.id === 'current-user' || !selectedMemberIds.includes(member.id))
    if (onMembersChange(nextMembers)) setMemberMode(null)
  }
  return <main className="app-shell"><div className="phone group-settings-phone">
    <header className="group-settings-header"><button type="button" aria-label="返回群聊" onClick={onBack}><img src={returnIcon} alt=""/></button><strong>群聊信息 ({members.length})</strong></header>
    <section className="group-settings-content">
      <div className="group-settings-members">{members.map((member) => <div className="group-settings-member" key={member.id}><span>{member.photo ? <img src={member.photo} alt=""/> : <User size={24}/>}</span><small>{getRoleDisplayName(member)}</small></div>)}<button type="button" className="group-settings-action" aria-label="增加成员" onClick={() => openMemberPicker('add')}><span><img src={addMemberIcon} alt=""/></span></button><button type="button" className="group-settings-action" aria-label="移出成员" onClick={() => openMemberPicker('remove')} disabled={!removableMembers.length}><span><img src={removeMemberIcon} alt=""/></span></button></div>
      <button type="button" className="group-settings-row" onClick={() => { setDraftName(group.name); setEditingName(true) }}><span>群聊名称</span><strong>{group.name}</strong></button>
      <button type="button" className="group-settings-clear" onClick={clear}>清空聊天记录</button>
    </section>
    {editingName && <div className="group-name-scrim" onClick={() => setEditingName(false)}><section className="group-name-dialog" role="dialog" aria-modal="true" aria-label="修改群聊名称" onClick={(event) => event.stopPropagation()}><header><strong>修改群聊名称</strong><button type="button" aria-label="关闭" onClick={() => setEditingName(false)}><X size={19}/></button></header><input autoFocus value={draftName} maxLength={30} onChange={(event) => setDraftName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') saveName() }} placeholder="请输入群聊名称"/><footer><button type="button" onClick={() => setEditingName(false)}>取消</button><button type="button" onClick={saveName}>保存</button></footer></section></div>}
    {memberMode && <div className="group-name-scrim" onClick={() => setMemberMode(null)}><section className="group-name-dialog group-member-dialog" role="dialog" aria-modal="true" aria-label={memberMode === 'add' ? '增加群成员' : '移出群成员'} onClick={(event) => event.stopPropagation()}><header><strong>{memberMode === 'add' ? '增加群成员' : '移出群成员'}</strong><button type="button" aria-label="关闭" onClick={() => setMemberMode(null)}><X size={19}/></button></header><div className="group-member-picker">{(memberMode === 'add' ? availableContacts : removableMembers).map((member) => <button type="button" className="group-member-picker-row" key={member.id} onClick={() => toggleMember(member.id)}><span className={'group-member-check' + (selectedMemberIds.includes(member.id) ? ' selected' : '')}>{selectedMemberIds.includes(member.id) ? '✓' : ''}</span><span className="group-member-picker-avatar">{member.photo ? <img src={member.photo} alt=""/> : <User size={20}/>}</span><strong>{getRoleDisplayName(member)}</strong></button>)}{!(memberMode === 'add' ? availableContacts : removableMembers).length && <p className="group-member-picker-empty">{memberMode === 'add' ? '没有可添加的联系人' : '没有可移出的成员'}</p>}</div><footer><button type="button" onClick={() => setMemberMode(null)}>取消</button><button type="button" disabled={!selectedMemberIds.length} onClick={saveMembers}>{memberMode === 'add' ? '添加' : '移出'}</button></footer></section></div>}
  </div></main>
}
