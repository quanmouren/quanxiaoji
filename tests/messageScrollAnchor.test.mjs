import test from 'node:test'
import assert from 'node:assert/strict'
import { captureMessageAnchor, restoreMessageAnchor } from '../src/useMessageScrollAnchor.ts'

function listFixture(count = 30) {
  let offset = 0
  const list = {
    clientHeight: 400,
    heights: Array(count).fill(60),
    ids: Array.from({ length: count }, (_, i) => String(i)),
    get scrollHeight() { return this.heights.reduce((a, b) => a + b, 0) },
    get scrollTop() { return offset },
    set scrollTop(value) { offset = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)) },
    getBoundingClientRect() { return { top: 100 } },
    querySelectorAll() {
      return this.ids.map((id, i) => ({
        dataset: { messageId: id },
        getBoundingClientRect: () => {
          const top = 100 + this.heights.slice(0, i).reduce((a, b) => a + b, 0) - offset
          return { top, bottom: top + this.heights[i] }
        },
      }))
    },
  }
  return list
}

test('长列表切换工具栏并发生文本换行后保持底部', () => {
  const list = listFixture()
  list.scrollTop = list.scrollHeight
  const anchor = captureMessageAnchor(list)
  list.clientHeight -= 25
  list.heights = list.heights.map(() => 85)
  restoreMessageAnchor(list, anchor)
  assert.equal(list.scrollTop + list.clientHeight, list.scrollHeight)
})

test('历史位置按消息锚点恢复，支持进入退出和图片延迟增高', () => {
  const list = listFixture()
  list.scrollTop = 625
  const anchor = captureMessageAnchor(list)
  const first = anchor.rows[0]
  for (const height of [100, 160, 60]) {
    list.heights[0] = height
    list.clientHeight = 350
    restoreMessageAnchor(list, anchor)
    assert.equal(captureMessageAnchor(list).rows[0].id, first.id)
    assert.equal(captureMessageAnchor(list).rows[0].offset, first.offset)
  }
})

test('连续勾选不改变布局时位置不变', () => {
  const list = listFixture()
  list.scrollTop = 625
  const anchor = captureMessageAnchor(list)
  for (let i = 0; i < 10; i++) restoreMessageAnchor(list, anchor)
  assert.equal(list.scrollTop, 625)
})

test('多选收到新消息，底部跟随、历史不跳动', () => {
  for (const bottom of [true, false]) {
    const list = listFixture()
    list.scrollTop = bottom ? list.scrollHeight : 625
    const anchor = captureMessageAnchor(list)
    list.ids.push('new')
    list.heights.push(120)
    restoreMessageAnchor(list, anchor)
    assert.equal(list.scrollTop, bottom ? list.scrollHeight - list.clientHeight : 625)
  }
})

test('短列表与键盘高度变化保持合法底部位置', () => {
  const list = listFixture(3)
  const anchor = captureMessageAnchor(list)
  for (const height of [120, 400]) {
    list.clientHeight = height
    restoreMessageAnchor(list, anchor)
    assert.equal(list.scrollTop, Math.max(0, list.scrollHeight - height))
  }
})

test('删除锚点后使用下一条存活消息', () => {
  const list = listFixture()
  list.scrollTop = 625
  const anchor = captureMessageAnchor(list)
  const index = list.ids.indexOf(anchor.rows[0].id)
  list.ids.splice(index, 1)
  list.heights.splice(index, 1)
  restoreMessageAnchor(list, anchor)
  const row = list.querySelectorAll().find((item) => item.dataset.messageId === anchor.rows[1].id)
  assert.equal(row.getBoundingClientRect().top - 100, anchor.rows[1].offset)
})
