import { Capacitor, registerPlugin } from '@capacitor/core'
import { ACTIVE_NOTIFICATION_SOUND_KEY, loadNotificationSounds } from './notificationSounds'

type PermissionResult = { granted: boolean }
export type ChatNotificationOpen = { conversationId: string; characterName: string }
type ChatNotificationPlugin = {
  requestPermission(): Promise<PermissionResult>
  addListener(eventName: 'chatNotificationOpened', listener: (notification: ChatNotificationOpen) => void): Promise<{ remove(): Promise<void> }>
  showReply(options: {
    conversationId: string
    characterName: string
    message: string
    soundBase64?: string
    soundUrl?: string
  }): Promise<void>
}

const ChatNotifications = registerPlugin<ChatNotificationPlugin>('ChatNotifications')

export function addChatNotificationOpenListener(listener: (notification: ChatNotificationOpen) => void) {
  return ChatNotifications.addListener('chatNotificationOpened', listener)
}

async function getActiveSoundOptions(): Promise<{ soundBase64?: string; soundUrl?: string }> {
  const activeId = localStorage.getItem(ACTIVE_NOTIFICATION_SOUND_KEY)
  if (!activeId) return {}

  const sound = (await loadNotificationSounds()).find((option) => option.id === activeId)
  if (!sound) return {}
  if (sound.url) return { soundUrl: sound.url }
  if (!sound.blob || sound.blob.size > 5 * 1024 * 1024) return {}

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result || ''))
    reader.readAsDataURL(sound.blob as Blob)
  })
  const comma = dataUrl.indexOf(',')
  return comma >= 0 ? { soundBase64: dataUrl.slice(comma + 1) } : {}
}

/** Returns true when Android handled the notification path. */
export async function notifyChatReply(
  conversationId: string,
  characterName: string,
  message: string,
): Promise<boolean> {
  if (!message.trim()) return false
  if (Capacitor.getPlatform() !== 'android') {
    // Browser notifications are available only while this page is running and
    // after the user has granted permission. Keep the configured app sound as
    // a separate fallback because browser notification sound is platform-owned.
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
    try {
      const notification = new Notification(characterName, { body: message, tag: conversationId })
      notification.onclick = () => { window.focus(); notification.close() }
    } catch (error) {
      console.warn('Browser chat notification could not be shown', error)
    }
    return false
  }
  try {
    const { granted } = await ChatNotifications.requestPermission()
    // Report that Android did not handle this reply so the caller can still
    // play the configured in-app sound as a fallback.
    if (!granted) return false
    const sound = await getActiveSoundOptions().catch(() => ({}))
    await ChatNotifications.showReply({ conversationId, characterName, message, ...sound })
    return true
  } catch (error) {
    console.warn('Android chat notification could not be shown', error)
    return false
  }
}
