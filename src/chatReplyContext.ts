export type TimedMessage = { id: string; role: 'user' | 'assistant'; content: string; sentAt?: string; error?: boolean }

// Only complete, timezone-qualified timestamps are reliable conversation dates.
// Never interpret a legacy display clock (or a date alone) as today's message.
export function getReliableMessageDate(message: { sentAt?: string }): Date | null {
  if (!message.sentAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(message.sentAt)) return null
  const date = new Date(message.sentAt)
  return Number.isNaN(date.getTime()) ? null : date
}

export function buildReplyTimeContext(messages: TimedMessage[], now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, proactive = false) {
  const format = (date: Date) => new Intl.DateTimeFormat('zh-CN', {
    timeZone, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(date)
  const describe = (message: TimedMessage | undefined) => {
    if (!message) return '无'
    const date = getReliableMessageDate(message)
    const age = date ? now.getTime() - date.getTime() : null
    const elapsed = age === null ? '未知，不得假定刚刚发送'
      : age < 0 ? '时间戳晚于当前时间，设备时钟可能异常，不得假定刚刚发送'
      : `${Math.floor(age / 86400000)} 天 ${Math.floor(age / 3600000) % 24} 小时 ${Math.floor(age / 60000) % 60} 分钟 ${Math.floor(age / 1000) % 60} 秒`
    return `发送者=${message.role === 'user' ? '用户（user）' : '角色自己（assistant）'}；发送时间=${date ? format(date) : '未知（没有可靠完整时间戳）'}；距今=${elapsed}`
  }
  const meaningful = messages.filter((message) => !message.error && message.content.trim())
  const latest = meaningful.at(-1)
  const latestUserIndex = meaningful.findLastIndex((message) => message.role === 'user')
  const answered = latestUserIndex >= 0 && meaningful.slice(latestUserIndex + 1).some((message) => message.role === 'assistant')
  return `【本轮对话时间上下文（隐含背景，不是待讨论话题）】
当前设备本地时间：${format(now)}；设备时区：${timeZone}；当前完整时间戳：${now.toISOString()}。
时区归属：上面的时间及以下消息发送时间统一按设备时区展示，不代表角色当地时间，也不自动证明用户当前所在地或时区。角色时区、用户时区及双方时差，仅依据人设、明确设置或对话中已确认的信息；没有可靠信息时标记为未知，不根据语言、昵称或设备时区猜测。
时间换算：消息距今时长由完整时间戳计算，与双方当地钟表时间无关；不要再对距今时长加减时差。确需回答当地时间或安排通话时，依据已确认的时区（考虑约定日期的夏令时）或明确的相对时差换算同一个时刻，并注意日期变化。若只知道相对时差而缺少基准时区，或必要信息未知、含糊、冲突，不能编造具体时间；仅在解决当前时间问题确有必要时简短澄清。
触发方式：${proactive ? '角色主动联系' : '用户请求生成回复（点击回复或重新生成不代表历史消息刚刚发送）'}。
最近一条有效消息：${describe(latest)}。
最近一条用户消息：${describe(meaningful[latestUserIndex])}。
回应状态：${latestUserIndex < 0 ? '没有用户消息' : answered ? '最近用户消息之后已有角色消息，不要将其当作新的待回复消息；用户尚未回应角色最后的话' : '最近用户消息之后尚无角色回复，但尚未回复不等于刚刚收到'}。
时间理解规则（普通回复与主动联系均适用）：
先结合实际间隔、当前时段和内容判断话题是否仍有效。早安、晚安、吃饭了吗、我先睡了等是具有时效性的情境表达：若已过去很久或跨日且原情境已结束，不要直接回复“嗯，晚安”等过期问候，不要假装对方现在仍在睡前、吃饭或等待。自然开启当前话题，或适当承接旧对话；不得编造对方这几天的经历。
跨过午夜但仅相隔几分钟仍可能是同一次对话；不要仅因日期变化就重开话题。刚发来的问候应自然回应，即使用户作息与常规时段不同。
长期有效的问题、约定和话题可继续回答，必要时自然体现间隔；不得按固定时长丢弃历史内容。时间未知时保持中性，不臆测“刚才”“今天”或具体经过几天。
严格区分 user 与 assistant，角色自己的旧话不是用户的新问题；已有回复时不要机械重复回应。
时间表达规则（普通回复、主动联系及重试统一适用）：
时间、时区和时差只用于后台理解消息时效与生活背景。默认不主动报时、不换算或对比双方时间、不询问对方几点，不反复强调“我们有时差”；收到这些背景信息不意味着回复必须展示它们。普通闲聊围绕用户当前话题；主动联系也不以报时、双方时间对比或询问几点作为默认开场。
当用户主动询问时间（例如“你那里几点了”）、约定通话或见面、讨论作息，或时差确实影响当前问题时，允许自然提供必要的时间信息。可以承接正在讨论的时间话题，但话题结束后不要继续强调。人设或世界书中的时差描述用于背景一致性，不构成每轮主动提及时差的要求。
角色可以在话题相关时自然体现符合当地时间和人设的生活状态，但不要为了体现时差反复插入“刚起床”“准备睡觉”等描述，不要仅凭当地时间编造固定作息，也不要断言用户正在做什么。
保留上述时间判断，只让与当前话题有关的信息进入自然回复；无需报告间隔或解释这些规则。`
}

// This limits a generation task's lifetime, not the age of messages it may answer.
export const REPLY_REQUEST_MAX_AGE_MS = 120_000
export function createReplyGuard(source: TimedMessage[], startedAt = Date.now()) {
  const ownMessageIds = new Set<string>()
  const signature = (items: TimedMessage[]) => JSON.stringify(items.filter((item) => !ownMessageIds.has(item.id)))
  const original = signature(source)
  return {
    acceptOwnMessage: (id: string) => { ownMessageIds.add(id) },
    isStale: (current: TimedMessage[], now = Date.now()) => now < startedAt || now - startedAt >= REPLY_REQUEST_MAX_AGE_MS || signature(current) !== original,
  }
}
