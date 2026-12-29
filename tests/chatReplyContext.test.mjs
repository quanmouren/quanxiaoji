import assert from 'node:assert/strict'
import test from 'node:test'
import { buildReplyTimeContext, createReplyGuard, getReliableMessageDate, REPLY_REQUEST_MAX_AGE_MS } from '../src/chatReplyContext.ts'

const message = (sentAt, content = '晚安', role = 'user', id = '1') => ({ id, role, content, sentAt })
const now = new Date('2026-12-15T06:00:00Z')
const context = (messages, time = now, proactive = false) => buildReplyTimeContext(messages, time, 'Asia/Shanghai', proactive)

test('新消息提供真实短间隔，并允许自然回应问候', () => {
  const result = context([message('2026-12-15T05:59:30Z')])
  assert.match(result, /0 天 0 小时 0 分钟 30 秒/)
  assert.match(result, /刚发来的问候应自然回应/)
  assert.match(result, /设备时区：Asia\/Shanghai/)
  assert.match(result, /14:00:00/)
})
test('几天前未回复的晚安仍是旧消息，不被标记为刚收到', () => {
  const result = context([message('2026-12-11T15:00:00Z')])
  assert.match(result, /3 天 15 小时 0 分钟 0 秒/)
  assert.match(result, /尚未回复不等于刚刚收到/)
  assert.match(result, /不要直接回复“嗯，晚安”等过期问候/)
})
test('跨午夜两分钟按实际间隔处理', () => {
  const result = context([message('2026-12-14T15:59:00Z')], new Date('2026-12-14T16:01:00Z'))
  assert.match(result, /0 天 0 小时 2 分钟 0 秒/)
  assert.match(result, /不要仅因日期变化就重开话题/)
})
test('长期问题不因旧时间被丢弃，构建上下文不修改记录', () => {
  const messages = [message('2026-12-01T00:00:00Z', '如何学习钢琴？')]
  const original = structuredClone(messages)
  assert.match(context(messages), /长期有效的问题、约定和话题可继续回答/)
  assert.deepEqual(messages, original)
})
test('最后一条角色消息与用户消息分别标注，错误消息不算回复', () => {
  const messages = [message('2026-12-11T15:00:00Z'), message('2026-12-12T01:00:00Z', '早安', 'assistant', '2')]
  assert.match(context(messages), /最近一条有效消息：发送者=角色自己（assistant）/)
  assert.match(context(messages), /用户尚未回应角色最后的话/)
  assert.match(context([messages[0], { ...messages[1], error: true }]), /尚无角色回复/)
})
test('缺少、损坏、不完整的时间戳不推断为今天', () => {
  for (const sentAt of [undefined, '23:00', '2026-12-15', 'invalid', '2026-12-15T23:00:00']) {
    const legacy = { ...message(sentAt), time: '23:00' }
    assert.equal(getReliableMessageDate(legacy), null)
    assert.match(context([legacy]), /发送时间=未知/)
    assert.match(context([legacy]), /距今=未知，不得假定刚刚发送/)
  }
})
test('普通回复和主动联系拥有相同时间判断规则', () => {
  const messages = [message('2026-12-11T15:00:00Z')]
  assert.equal(context(messages).split('时间理解规则')[1], context(messages, now, true).split('时间理解规则')[1])
})
test('未来时间戳不被截断成刚刚收到', () => {
  assert.match(context([message('2026-12-16T00:00:00Z')]), /设备时钟可能异常/)
})
test('请求守卫拒绝新消息、编辑和删除；允许本轮分段输出', () => {
  const source = [message('2026-12-11T15:00:00Z')]
  const guard = createReplyGuard(source, 1000)
  assert.equal(guard.isStale(source, 1100), false)
  assert.equal(guard.isStale([...source, message(undefined, '现在有新问题', 'user', '2')], 1100), true)
  assert.equal(guard.isStale([{ ...source[0], content: '编辑后内容' }], 1100), true)
  assert.equal(guard.isStale([], 1100), true)
  guard.acceptOwnMessage('reply-1')
  const partial = [...source, message(undefined, '第一段', 'assistant', 'reply-1')]
  assert.equal(guard.isStale(partial, 1100), false)
  assert.equal(guard.isStale([...partial, message(undefined, '新消息', 'user', '3')], 1100), true)
})
test('休眠后过期请求不可发送，重新发起的请求可使用多年旧消息', () => {
  const source = [message('2020-01-01T00:00:00Z')]
  assert.equal(createReplyGuard(source, 1000).isStale(source, 1000 + REPLY_REQUEST_MAX_AGE_MS), true)
  assert.equal(createReplyGuard(source, 200000).isStale(source, 200001), false)
})

test('闲聊与主动消息共享隐含时间规则，允许必要的时间问答与安排', () => {
  for (const proactive of [false, true]) {
    for (const content of ['今天看到一只可爱的猫', '你那里几点了', '约明天晚上通话吧']) {
      const result = context([message('2026-12-15T05:59:30Z', content)], now, proactive)
      assert.match(result, /默认不主动报时、不换算或对比双方时间、不询问对方几点/)
      assert.match(result, /主动联系也不以报时、双方时间对比或询问几点作为默认开场/)
      assert.match(result, /允许自然提供必要的时间信息/)
      assert.match(result, /不要为了体现时差反复插入/)
      assert.match(result, /不构成每轮主动提及时差的要求/)
    }
  }
})

test('设备时区不冒充双方时区；未知信息不编造，安排时间考虑日期和夏令时', () => {
  const result = context([message('2026-12-15T05:59:30Z')])
  assert.match(result, /不代表角色当地时间，也不自动证明用户当前所在地或时区/)
  assert.match(result, /没有可靠信息时标记为未知/)
  assert.match(result, /考虑约定日期的夏令时/)
  assert.match(result, /注意日期变化/)
  assert.match(result, /不能编造具体时间/)
})

test('切换显示时区仅改变当地日期和钟表，不改变消息年龄', () => {
  const messages = [message('2026-12-14T16:59:00+01:00')]
  const instant = new Date('2026-12-14T16:01:00Z')
  const shanghai = buildReplyTimeContext(messages, instant, 'Asia/Shanghai')
  const newYork = buildReplyTimeContext(messages, instant, 'America/New_York')
  assert.match(shanghai, /2026年12月15日.*00:01:00/)
  assert.match(newYork, /2026年12月14日.*11:01:00/)
  for (const result of [shanghai, newYork]) {
    assert.match(result, /距今=0 天 0 小时 2 分钟 0 秒/)
    assert.match(result, /不要再对距今时长加减时差/)
    assert.match(result, /不要仅因日期变化就重开话题/)
  }
})
