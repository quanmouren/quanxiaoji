import { useRef, useSyncExternalStore, type ChangeEvent } from 'react'
import defaultAvatar from './assets/Default avatar.png'

const AVATAR_KEY = 'mira-user-avatar'
const AVATAR_EVENT = 'mira-user-avatar-changed'

function getAvatar() {
  return localStorage.getItem(AVATAR_KEY) || defaultAvatar
}

function subscribe(onChange: () => void) {
  window.addEventListener(AVATAR_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(AVATAR_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

type UserAvatarProps = { className: string; label?: string }

export default function UserAvatar({ className, label = '更换用户头像' }: UserAvatarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const avatar = useSyncExternalStore(subscribe, getAvatar, () => defaultAvatar)
  const selectAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      try {
        localStorage.setItem(AVATAR_KEY, reader.result)
        window.dispatchEvent(new Event(AVATAR_EVENT))
      } catch {
        window.alert('头像保存失败，图片可能过大，请选择较小的图片')
      }
    }
    reader.readAsDataURL(file)
    event.target.value = ''
  }

  return <>
      <button type="button" className={`shared-user-avatar ${className}`} aria-label={label} onClick={(event) => { event.stopPropagation(); inputRef.current?.click() }}>
      <img src={avatar} alt="用户头像"/>
    </button>
    <input ref={inputRef} className="shared-user-avatar-input" type="file" accept="image/*" onChange={selectAvatar}/>
  </>
}
