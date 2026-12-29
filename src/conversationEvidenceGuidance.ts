import type { TimedMessage } from './chatReplyContext'

/** Separates literal chat evidence from profile, memory, and setting context. */
export function buildConversationEvidenceContext(messages: TimedMessage[]) {
  const meaningful = messages.filter((message) => !message.error && message.content.trim())
  const latest = meaningful.at(-1)
  const latestUserIndex = meaningful.findLastIndex((message) => message.role === 'user')
  const latestUser = latestUserIndex >= 0 ? meaningful[latestUserIndex] : undefined
  const afterLatestUser = latestUserIndex >= 0 ? meaningful.slice(latestUserIndex + 1) : []
  const assistantAfterUser = afterLatestUser.filter((message) => message.role === 'assistant')
  const userAfterLatestAssistant = latestUser && latest?.role === 'assistant'

  return `【本轮对话证据与资料来源】
来源优先级：用户在本聊天中实际发送的 user 消息，是判断用户明确说过、回答过或当前正在表达什么的首要证据。角色 assistant 消息只代表角色自己说过的话，不代表用户认同、回答或经历。若用户当前消息与旧背景资料不一致，以用户当前明确表达为准。
用户人设/账号基本资料是用户提供的长期背景，只用于在相关时帮助理解；它不是聊天记录、不是用户此刻的状态、不是对角色提问的回答，也不是用户最近主动提起的话题。不要仅为展示记忆而复述、改写或评价资料中的习惯，不要把资料改写成用户在聊天里说过的话。只有当前话题确实相关时才谨慎参考，并且不得声称该信息是用户刚刚说的。
世界书和角色设定是设定/创作背景，不是用户聊天发言或现实事实的证据。向量记忆摘要是对旧记录的概括，可能有遗漏或措辞变化；可在相关时作为背景线索，不得作为用户的逐字原话。剧情应用共享记忆属于另一段互动经历，也不能当作用户在当前微信对话中刚说的话。按需回查的聊天原文只有在其来源、说话人和文字明确时，才可作为那段历史中的直接证据。
当前聊天状态：${latest ? `最近有效消息来自${latest.role === 'user' ? '用户' : '角色'}；${latest.role === 'assistant' ? '用户尚未回复角色最后一条消息' : '用户最近一条消息之后角色是否已经回复，以后续聊天记录为准'}` : '当前没有有效聊天消息'}。最近的用户原话${latestUser ? `为：${latestUser.content}` : '：无'}。${assistantAfterUser.length && latest?.role === 'assistant' ? `用户最近发言之后，角色已发送：${assistantAfterUser.map((message) => message.content).join('；')}。这些是角色的发言，不是用户对这些内容的回答。` : ''}${userAfterLatestAssistant ? '用户已在角色最近发言之后发送新消息；优先回应该条用户消息。' : ''}
若角色上一条消息提出了问题，而最近有效消息仍来自角色，说明该问题尚未得到用户回复。不要从用户人设、账号资料、世界书、摘要或剧情记忆中推断用户已回答；尊重未回复状态，不要把推测包装成双方刚讨论过的事实。可自然换个话题或简短关心，不必再次追问同一问题。
引用用户原话时，只能引用实际 user 聊天消息或来源明确的回查原文；不得引用人设、世界书、摘要或角色自己的消息冒充用户原话。`
}

export const CONVERSATION_EVIDENCE_GUIDANCE = `【背景资料与当前聊天的使用原则】
不要把用户人设、个人简介、账号基本资料、世界书内容、语义摘要或其他互动场景的记忆，当成当前聊天里用户实际说过的话、当前状态或对角色提问的回答。
当前用户明确表达优先于旧背景。背景资料仅在与当前话题相关时辅助理解；不要为展示记忆而主动复述或评价资料内容，不要因此引入当前聊天未涉及的话题。
角色提问后若用户没有发来新的 user 消息，就视为尚未收到回答。不得用任何背景资料替用户补答，也不得声称双方已经聊过。引用用户的话时必须能在真实用户聊天消息中核实，不能把背景资料或摘要伪装成原话。`
