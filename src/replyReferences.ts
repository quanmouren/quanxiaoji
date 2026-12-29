export type ReplyQuoteTarget = { messageId: string; name: string; content: string }
export type ReplyReferenceBlock = { text: string; quote?: ReplyQuoteTarget }

/** Split model output on reply-to controls and accept only user-message IDs supplied for this request. */
export function parseReplyReferenceBlocks(reply: string, targets: Map<string, ReplyQuoteTarget>): ReplyReferenceBlock[] {
  const marker = /\[\[reply-to:([^\]]+)\]\]([\s\S]*?)\[\[\/reply-to\]\]/gi
  const matches = [...reply.matchAll(marker)]
  const stripControls = (text: string) => text.replace(/\[\[\/?reply-to\b[^\]]*(?:\]\]|$)/gi, '')
  const blocks: ReplyReferenceBlock[] = []
  const append = (text: string) => {
    const clean = stripControls(text)
    if (clean) blocks.push({ text: clean })
  }
  let cursor = 0
  for (let index = 0; index < matches.length; index++) {
    const match = matches[index]
    const start = match.index ?? cursor
    append(reply.slice(cursor, start))
    const clean = stripControls(match[2])
    const quote = targets.get(match[1].trim())
    if (clean) blocks.push({ text: clean, ...(quote ? { quote } : {}) })
    cursor = start + match[0].length
  }
  append(reply.slice(cursor))
  return blocks
}

export function validReplyQuoteTargets(messages: Array<{ id: string; role: string; content: string; error?: boolean }>, nameForUser: string) {
  const targets = new Map<string, ReplyQuoteTarget>()
  for (const message of messages) {
    if (message.role !== 'user' || message.error || !message.content.trim()) continue
    targets.set(message.id, { messageId: message.id, name: nameForUser, content: message.content })
  }
  return targets
}

/** Keep the first reference card for a user message in a reply; leave all text segments intact. */
export function deduplicateReplyQuotes<T extends { quote?: ReplyQuoteTarget }>(segments: T[]): T[] {
  const referenced = new Set<string>()
  return segments.map((segment) => {
    if (!segment.quote) return segment
    if (referenced.has(segment.quote.messageId)) {
      const { quote: _duplicate, ...withoutQuote } = segment
      return withoutQuote as T
    }
    referenced.add(segment.quote.messageId)
    return segment
  })
}
