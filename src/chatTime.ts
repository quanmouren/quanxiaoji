export type ChatMessageDateSource = { time: string; sentAt?: string }

export const parseMessageDate = (message: ChatMessageDateSource) => {
  if (message.sentAt) {
    const parsed = new Date(message.sentAt)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  const [hours = '0', minutes = '0'] = message.time.split(':')
  const date = new Date()
  date.setHours(Number(hours) || 0, Number(minutes) || 0, 0, 0)
  return date
}

export const sameCalendarDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const to12Hour = (hour24: number) => hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24

export const formatTimeLabel = (date: Date, now: Date) => {
  const hour24 = date.getHours()
  const minute = String(date.getMinutes()).padStart(2, '0')
  const clock = `${to12Hour(hour24)}:${minute}`
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const messageDay = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const dayDifference = Math.round((today.getTime() - messageDay.getTime()) / 86400000)
  if (sameCalendarDay(date, now)) {
    const period = hour24 < 6 ? '凌晨' : hour24 < 9 ? '早上' : hour24 < 12 ? '上午' : hour24 < 18 ? '下午' : '晚上'
    return `${period} ${clock}`
  }
  if (dayDifference === 1) return `昨天 ${clock}`
  if (dayDifference > 1 && dayDifference < 7) return `${['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()]} ${clock}`
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}
