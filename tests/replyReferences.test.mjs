import assert from 'node:assert/strict'
import test from 'node:test'
import { parseReplyReferenceBlocks, validReplyQuoteTargets } from '../src/replyReferences.ts'

const messages = [
  { id: 'user-old', role: 'user', content: '上周你推荐的那本书叫什么？' },
  { id: 'assistant-1', role: 'assistant', content: '我找找。' },
  { id: 'user-latest', role: 'user', content: '今天也下雨了。' },
]
const targets = validReplyQuoteTargets(messages, '小林')

test('只把清单中的用户消息构造成有效引用目标', () => {
  assert.deepEqual([...targets.keys()], ['user-old', 'user-latest'])
  assert.equal(targets.get('user-old').content, '上周你推荐的那本书叫什么？')
  assert.equal(targets.has('assistant-1'), false)
})

test('逐段引用不同消息，未标记的新话题保持无引用', () => {
  const output = '我记得你问过。\n[[reply-to:user-old]]是《海边的卡夫卡》。[[/reply-to]]\n[[reply-to:user-latest]]这雨下得真久。[[/reply-to]]\n换个话题，周末想做什么？'
  const parsed = parseReplyReferenceBlocks(output, targets)
  assert.equal(parsed.length, 5)
  assert.equal(parsed[0].quote, undefined)
  assert.equal(parsed[1].quote.messageId, 'user-old')
  assert.equal(parsed[2].quote, undefined)
  assert.equal(parsed[3].quote.messageId, 'user-latest')
  assert.equal(parsed[4].quote, undefined)
})

test('同一条用户消息的多个连续回复沿用对应引用', () => {
  const parsed = parseReplyReferenceBlocks('[[reply-to:user-old]]先给你找一下。[[message]]找到了，是《海边的卡夫卡》。[[/reply-to]]', targets)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].quote.messageId, 'user-old')
  assert.match(parsed[0].text, /\[\[message\]\]/)
})

test('伪造 ID、assistant ID 与残缺标记均不生成引用，也不泄漏控制标记', () => {
  for (const raw of ['[[reply-to:forged]]答复。[[/reply-to]]', '[[reply-to:assistant-1]]答复。[[/reply-to]]', '[[reply-to:user-old答复。', '答复。[[/reply-to]]']) {
    const parsed = parseReplyReferenceBlocks(raw, targets)
    assert.equal(parsed.some((part) => part.quote), false)
    assert.equal(parsed.some((part) => /\[\[\/?reply-to/.test(part.text)), false)
  }
})

test('新话题默认不引用，模型输出中的无效引用只作为无引用正文', () => {
  const parsed = parseReplyReferenceBlocks('[[reply-to:not-in-chat]]最近发现一家新咖啡店。[[/reply-to]]', targets)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].quote, undefined)
  assert.equal(parsed[0].text, '最近发现一家新咖啡店。')
})

test('缺少用户候选消息时引用标记被清理，不产生卡片', () => {
  const none = validReplyQuoteTargets([{ id: 'err', role: 'user', content: '坏消息', error: true }], 'User')
  const parsed = parseReplyReferenceBlocks('[[reply-to:err]]正常回复。[[/reply-to]]', none)
  assert.deepEqual(parsed, [{ text: '正常回复。' }])
})
