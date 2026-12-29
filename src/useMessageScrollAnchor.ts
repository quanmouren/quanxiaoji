import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'

type ScrollAnchor = { bottom: boolean; rows: Array<{ id: string; offset: number }> }

export function captureMessageAnchor(list: HTMLElement): ScrollAnchor {
  const top = list.getBoundingClientRect().top
  return {
    bottom: list.scrollHeight - list.clientHeight - list.scrollTop <= 24,
    rows: Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]'))
      .filter((row) => row.getBoundingClientRect().bottom > top)
      .map((row) => ({ id: row.dataset.messageId!, offset: row.getBoundingClientRect().top - top })),
  }
}

export function restoreMessageAnchor(list: HTMLElement, anchor: ScrollAnchor) {
  if (anchor.bottom) {
    list.scrollTop = list.scrollHeight
    return
  }
  const rows = new Map(Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]')).map((row) => [row.dataset.messageId, row]))
  // If the first visible message was deleted, keep the next surviving message.
  for (const saved of anchor.rows) {
    const row = rows.get(saved.id)
    if (!row) continue
    list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - saved.offset
    break
  }
}

export function useMessageScrollAnchor(listRef: RefObject<HTMLElement | null>, selecting: boolean) {
  const anchor = useRef<ScrollAnchor | null>(null)
  const pending = useRef(false)
  const capture = useCallback(() => {
    const list = listRef.current
    if (list) anchor.current = captureMessageAnchor(list)
    pending.current = true
  }, [listRef])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const restore = () => {
      if (!list.getClientRects().length || !anchor.current) return
      restoreMessageAnchor(list, anchor.current)
    }
    if (selecting || pending.current) restore()
    pending.current = false
    const remember = () => {
      if (list.getClientRects().length) anchor.current = captureMessageAnchor(list)
    }
    // Capture after layout restoration; subsequent resizes include keyboard
    // animation and asynchronously loaded stickers, without fixed timers.
    remember()
    const observer = new ResizeObserver(restore)
    observer.observe(list)
    for (const child of list.children) observer.observe(child)
    list.addEventListener('scroll', remember)
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', remember)
    }
  })
  return capture
}
