import { createElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, FileUp, Grip, Heart, MessageCircle, MoreHorizontal, Pencil, Plus, RotateCcw, Settings2, Star, Trash2, X } from 'lucide-react'
import { importSillyTavernCard, saveImportedCharacterWorldbooks, type ImportedCharacterWorldbook } from './sillyTavernCard'
import { finishApiConsoleEntry, startApiConsoleEntry } from './apiConsole'
import type { ChatTarget } from './ChatHome'
import RoleEditorPage from './RoleEditorPage'
import { loadSharedStoryPresetsPersistent, loadStoryCharacterData, loadStoryCharacterDataPersistent, loadWechatHistoryForCharacter, saveSharedStoryPresets, saveStoryCharacterData, type StoryCharacterData, type StoryMessage, type StoryPreset, type StoryPresetGroup, type StoryPresetPrompt, type StoryPresetRegexRule, type StorySave, type StoryWorldbook } from './storyStore'
import './StoryApp.css'
import { TYPO_COMMUNICATION_GUIDANCE } from './typoCommunication'
import { MESSAGE_REFERENCE_GUIDANCE } from './messageReferenceGuidance'

type StoryRole = ChatTarget & { birthday?: string; note?: string; appellation?: string; persona?: string; photo?: string; emojiGroupIds?: string[]; worldbookIds?: string[]; cardWorldbookIds?: string[]; cardWorldbookTitles?: string[]; cardRegexRules?: StoryPresetRegexRule[]; sillyTavernCard?: boolean; bilingualReplies?: boolean; replyMinCount?: number; replyMaxCount?: number }
type StoryTab = '剧情' | '世界书' | '预设' | '正则'
const ROLES_KEY = 'mira-custom-roles'
const ACTIVE_STORY_ROLE_KEY = 'miru-active-story-role-v1'
const STORY_GREETING_PAGES_KEY = 'miru-story-greeting-pages-v1'
const STORY_SCROLL_POSITIONS_KEY = 'miru-story-scroll-positions-v1'
function readStoryGreetingPages() {
  try {
    if (typeof localStorage === 'undefined') return new Map<string, number>()
    const parsed = JSON.parse(localStorage.getItem(STORY_GREETING_PAGES_KEY) ?? '{}') as Record<string, unknown>
    return new Map(Object.entries(parsed).flatMap(([id, value]) => typeof value === 'number' && Number.isInteger(value) && value >= 0 ? [[id, value] as const] : []))
  } catch { return new Map<string, number>() }
}
const storyGreetingPages = readStoryGreetingPages()
function rememberStoryGreetingPage(roleId: string, pageIndex: number) {
  if (!roleId || !Number.isInteger(pageIndex) || pageIndex < 0) return
  storyGreetingPages.set(roleId, pageIndex)
  try { localStorage.setItem(STORY_GREETING_PAGES_KEY, JSON.stringify(Object.fromEntries(storyGreetingPages))) } catch { /* Keep the position in memory for this app session. */ }
}
function readStoryGreetingPage(roleId: string) {
  return storyGreetingPages.get(roleId) ?? 0
}
function readStoryScrollPositions() {
  try {
    if (typeof sessionStorage === 'undefined') return new Map<string, number>()
    const parsed = JSON.parse(sessionStorage.getItem(STORY_SCROLL_POSITIONS_KEY) ?? '{}') as Record<string, unknown>
    return new Map(Object.entries(parsed).flatMap(([id, value]) => typeof value === 'number' && Number.isFinite(value) ? [[id, value] as const] : []))
  } catch { return new Map<string, number>() }
}
const storyScrollPositions = readStoryScrollPositions()
function rememberStoryScrollPosition(roleId: string, scrollTop: number) {
  if (!Number.isFinite(scrollTop)) return
  storyScrollPositions.set(roleId, scrollTop)
  try { sessionStorage.setItem(STORY_SCROLL_POSITIONS_KEY, JSON.stringify(Object.fromEntries(storyScrollPositions))) } catch { /* Keep the position in memory for this app session. */ }
}
const uid = (prefix: string) => `${prefix}_${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`}`
const PRESET_SETTING_KEYS = ['temperature', 'frequency_penalty', 'presence_penalty', 'top_p', 'top_k', 'top_a', 'min_p', 'repetition_penalty', 'rep_pen', 'rep_pen_range', 'rep_pen_decay', 'rep_pen_slope', 'max_context_unlocked', 'openai_max_context', 'openai_max_tokens', 'max_tokens', 'max_length', 'max_completion_tokens', 'seed', 'n', 'stop', 'stream', 'stream_openai', 'dry_multiplier', 'dry_base', 'dry_allowed_length', 'dry_penalty_last_n', 'mirostat_mode', 'mirostat_tau', 'mirostat_eta', 'smoothing_factor', 'guidance_scale']
const API_PRESET_SETTING_KEYS = new Set(['frequency_penalty', 'presence_penalty', 'top_p', 'top_k', 'repetition_penalty', 'max_tokens', 'max_completion_tokens', 'seed', 'n', 'stop'])

function readPresetGenerationSettings(root: Record<string, unknown>) {
  return Object.fromEntries(PRESET_SETTING_KEYS.flatMap((key) => {
    const value = root[key]
    return typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string' || Array.isArray(value) ? [[key, value]] : []
  }))
}

function compilePresetRegex(findRegex: string) {
  const source = findRegex.trim()
  if (!source) throw new Error('查找正则式不能为空')
  let pattern = source
  let flags = 'g'
  if (source.startsWith('/')) {
    let closingSlash = -1
    for (let index = source.length - 1; index > 0; index--) {
      if (source[index] !== '/') continue
      let slashes = 0
      for (let cursor = index - 1; cursor >= 0 && source[cursor] === '\\'; cursor--) slashes++
      if (slashes % 2 === 0) { closingSlash = index; break }
    }
    if (closingSlash > 0) {
      pattern = source.slice(1, closingSlash)
      flags = source.slice(closingSlash + 1) || 'g'
    }
  }
  return new RegExp(pattern, flags)
}

function presetRegexError(findRegex: string) {
  try { compilePresetRegex(findRegex); return '' }
  catch (cause) { return cause instanceof Error ? cause.message : '正则表达式无效' }
}

function readPresetRegexRules(value: unknown): StoryPresetRegexRule[] {
  if (!value || typeof value !== 'object') return []
  const root = value as Record<string, unknown>
  const extensions = root.extensions && typeof root.extensions === 'object' ? root.extensions as Record<string, unknown> : {}
  const source = Array.isArray(extensions.regex_scripts) ? extensions.regex_scripts : Array.isArray(root.regex_scripts) ? root.regex_scripts : []
  const known = new Set(['id', 'scriptName', 'findRegex', 'replaceString', 'disabled', 'placement', 'promptOnly', 'markdownOnly', 'minDepth', 'maxDepth', 'runOnEdit', 'substituteRegex', 'trimStrings'])
  return source.flatMap((item, index) => {
    if (!item || typeof item !== 'object') return []
    const raw = item as Record<string, unknown>
    const placement = Array.isArray(raw.placement) ? raw.placement.map(Number).filter(Number.isFinite) : [2]
    const trimStrings = Array.isArray(raw.trimStrings) ? raw.trimStrings.map(String) : []
    const extra = Object.fromEntries(Object.entries(raw).filter(([key]) => !known.has(key)))
    return [{
      id: String(raw.id ?? `regex-${index + 1}-${Math.random().toString(36).slice(2, 7)}`),
      scriptName: String(raw.scriptName ?? `正则规则 ${index + 1}`),
      findRegex: String(raw.findRegex ?? ''),
      replaceString: String(raw.replaceString ?? ''),
      enabled: raw.disabled !== true,
      placement: placement.length ? placement : [2],
      promptOnly: raw.promptOnly !== false,
      markdownOnly: raw.markdownOnly === true,
      minDepth: raw.minDepth == null ? null : Math.max(0, Number(raw.minDepth) || 0),
      maxDepth: raw.maxDepth == null ? null : Math.max(0, Number(raw.maxDepth) || 0),
      runOnEdit: raw.runOnEdit === true,
      substituteRegex: Number(raw.substituteRegex) || 0,
      trimStrings,
      ...(Object.keys(extra).length ? { extra } : {}),
    }]
  })
}

function applyPresetRegexRules(messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>, rules: StoryPresetRegexRule[], promptOnly = true) {
  const errors: string[] = []
  const transformed = messages.map((message, messageIndex) => {
    if (message.role === 'system') return message
    let content = message.content
    const depth = messages.slice(messageIndex + 1).filter((item) => item.role !== 'system').length + 1
    for (const rule of rules) {
      const placement = rule.placement ?? [2]
      const matchingPlacement = message.role === 'user' ? placement.includes(1) : placement.includes(2)
      if (!rule.enabled || rule.promptOnly !== promptOnly || !matchingPlacement) continue
      if (rule.minDepth != null && depth < rule.minDepth) continue
      if (rule.maxDepth != null && depth > rule.maxDepth) continue
      try { content = content.replace(compilePresetRegex(rule.findRegex), rule.replaceString) }
      catch (cause) { errors.push(`${rule.scriptName}：${cause instanceof Error ? cause.message : '正则表达式无效'}`) }
    }
    return { ...message, content }
  })
  return { messages: transformed, errors: [...new Set(errors)] }
}

function loadRoles(): StoryRole[] {
  try { const roles = JSON.parse(localStorage.getItem(ROLES_KEY) ?? '[]') as StoryRole[]; return Array.isArray(roles) ? roles : [] } catch { return [] }
}

function toWechatWorldbook(book: StoryWorldbook, characterName: string): ImportedCharacterWorldbook {
  const entries = book.entries?.length ? book.entries.map((entry) => ({
    id: entry.id,
    comment: entry.comment,
    keys: [...entry.keys],
    secondaryKeys: [...entry.secondaryKeys],
    content: entry.content,
    enabled: entry.enabled,
    constant: entry.constant,
    selective: entry.selective,
    insertionOrder: entry.insertionOrder ?? 100,
    position: entry.position ?? 0,
    depth: entry.depth ?? 0,
    metadata: { probability: entry.probability ?? 100, role: entry.injectionRole ?? 'system' },
  })) : book.content.trim() ? [{
    id: uid('wechat-worldbook-entry'), comment: '全文', keys: [], secondaryKeys: [], content: book.content,
    enabled: true, constant: true, selective: false, insertionOrder: 100, position: 0, depth: 0, metadata: {},
  }] : []
  return {
    id: `rolecard-${book.id}`,
    title: book.name.startsWith(`${characterName} - `) ? book.name : `${characterName} - ${book.name || '角色卡世界书'}`,
    section: 'offline',
    category: '角色卡导入',
    createdAt: Date.now(),
    entries,
  }
}

function readPresetLayout(value: unknown): { prompts: StoryPresetPrompt[]; groups: StoryPresetGroup[] } {
  if (!value || typeof value !== 'object') return { prompts: [], groups: [] }
  const preset = value as Record<string, unknown>
  const groupList = new Map<string, StoryPresetGroup>()
  const groupAliases = new Map<string, string>()
  const importedGroupIds = new Set<string>()
  let groupSequence = 0
  const addGroup = (name: string, sourceId = '') => {
    const alias = sourceId || name
    const priorId = groupAliases.get(alias)
    if (priorId) return groupList.get(priorId)!
    const id = `preset-group-${++groupSequence}`
    const group = { id, name: name.trim() || `分组 ${groupSequence}`, enabled: true, promptIds: [] as string[] }
    groupList.set(id, group)
    groupAliases.set(alias, id)
    if (!groupAliases.has(group.name)) groupAliases.set(group.name, id)
    return group
  }
  const promptManager = preset.promptManager && typeof preset.promptManager === 'object' ? preset.promptManager as Record<string, unknown> : null
  const extensions = preset.extensions && typeof preset.extensions === 'object' ? preset.extensions as Record<string, unknown> : null
  const baibaiToolkit = extensions?.baibaiToolkit && typeof extensions.baibaiToolkit === 'object' ? extensions.baibaiToolkit as Record<string, unknown> : null
  const toolkitGroupData = baibaiToolkit?.presetPromptGroups && typeof baibaiToolkit.presetPromptGroups === 'object' ? baibaiToolkit.presetPromptGroups as Record<string, unknown> : null
  const importedGroups = [toolkitGroupData?.groups, preset.prompt_groups, preset.promptGroups, preset.groups, promptManager?.groups].find(Array.isArray) as unknown[] | undefined
  const importedPromptGroups = toolkitGroupData?.prompts && typeof toolkitGroupData.prompts === 'object' ? toolkitGroupData.prompts as Record<string, unknown> : null
  const promptOrder = Array.isArray(preset.prompt_order) ? preset.prompt_order.find((entry) => entry && typeof entry === 'object' && Array.isArray((entry as Record<string, unknown>).order)) as Record<string, unknown> | undefined : undefined
  const promptOrderEntries = Array.isArray(promptOrder?.order) ? promptOrder.order as Array<Record<string, unknown>> : []
  const promptOrderEnabled = new Map(promptOrderEntries.map((entry) => [String(entry.identifier ?? ''), entry.enabled]))
  const sources: Array<{ item: unknown; groupId?: string }> = []
  const pendingRefs: Array<{ promptId: string; groupId: string }> = []
  if (importedGroups) for (const [index, item] of importedGroups.entries()) {
    if (!item || typeof item !== 'object') continue
    const source = item as Record<string, unknown>
    const sourceId = String(source.id ?? source.identifier ?? source.uid ?? '')
    const name = String(source.name ?? source.title ?? source.label ?? source.identifier ?? `分组 ${index + 1}`)
    const group = addGroup(name, sourceId)
    importedGroupIds.add(group.id)
    group.enabled = source.enabled !== false
    const children = [source.prompts, source.items, source.entries, source.children, source.prompt_ids, source.promptIds].find(Array.isArray) as unknown[] | undefined
    for (const child of children ?? []) {
      if (typeof child === 'string' || typeof child === 'number') pendingRefs.push({ promptId: String(child), groupId: group.id })
      else sources.push({ item: child, groupId: group.id })
    }
  }
  const labels: Record<string, string> = { system_prompt: '系统提示词', post_history_instructions: '历史后指令', jailbreak_prompt: '越狱提示词', persona_description: '角色描述' }
  const headerGroup = groupList.get(groupAliases.get('预设头部') ?? '') ?? addGroup('预设头部', 'preset-header')
  for (const key of Object.keys(labels)) {
    const text = preset[key]
    if (typeof text === 'string' && text.trim()) sources.push({ item: { identifier: `field-${key}`, name: labels[key], role: 'system', content: text }, groupId: headerGroup.id })
  }
  const promptArray = Array.isArray(preset.prompts) ? preset.prompts : Array.isArray(promptManager?.prompts) ? promptManager.prompts : []
  for (const item of promptArray) {
    if (!item || typeof item !== 'object') continue
    const prompt = item as Record<string, unknown>
    const children = [prompt.prompts, prompt.items, prompt.entries, prompt.children].find(Array.isArray) as unknown[] | undefined
    const isGroup = prompt.isGroup === true || prompt.is_group === true || prompt.type === 'group' || prompt.kind === 'group'
    if (isGroup && children) {
      const group = addGroup(String(prompt.name ?? prompt.title ?? prompt.label ?? '分组'), String(prompt.id ?? prompt.identifier ?? ''))
      group.enabled = prompt.enabled !== false
      for (const child of children) sources.push({ item: child, groupId: group.id })
    } else {
      const groupName = typeof prompt.group === 'string' ? prompt.group : typeof prompt.group_name === 'string' ? prompt.group_name : typeof prompt.groupName === 'string' ? prompt.groupName : ''
      const mapping = importedPromptGroups?.[String(prompt.identifier ?? prompt.id ?? '')]
      const mappingObject = mapping && typeof mapping === 'object' ? mapping as Record<string, unknown> : null
      const groupRef = String(mappingObject?.groupId ?? prompt.group_id ?? prompt.groupId ?? '')
      const group = groupRef ? groupAliases.get(groupRef) : groupName ? groupAliases.get(groupName) ?? addGroup(groupName).id : undefined
      sources.push({ item, ...(group ? { groupId: group } : {}) })
    }
  }
  const prompts: StoryPresetPrompt[] = []
  const seen = new Set<string>()
  for (const [index, source] of sources.entries()) {
    if (!source.item || typeof source.item !== 'object') continue
    const prompt = source.item as Record<string, unknown>
    const id = String(prompt.id ?? prompt.identifier ?? prompt.uid ?? prompt.name ?? `prompt-${index}`)
    if (seen.has(id)) continue
    seen.add(id)
    const content = typeof prompt.content === 'string' ? prompt.content.trim() : typeof prompt.prompt === 'string' ? prompt.prompt.trim() : ''
    const role = prompt.role === 'user' || prompt.role === 'assistant' ? prompt.role : 'system'
    const name = typeof prompt.name === 'string' && prompt.name.trim() ? prompt.name.trim() : typeof prompt.identifier === 'string' && prompt.identifier.trim() ? prompt.identifier.trim() : `提示词 ${index + 1}`
    const ref = String(prompt.group_id ?? prompt.groupId ?? prompt.group ?? prompt.group_name ?? prompt.groupName ?? '')
    const groupId = source.groupId ?? groupAliases.get(ref) ?? (importedPromptGroups ? undefined : headerGroup.id)
    const orderedEnabled = promptOrderEnabled.get(id)
    prompts.push({ id, name, role, content, enabled: typeof orderedEnabled === 'boolean' ? orderedEnabled : prompt.enabled !== false, marker: prompt.marker === true, ...(groupId ? { groupId } : {}) })
    const group = groupId ? groupList.get(groupId) : undefined
    if (group && !group.promptIds.includes(id)) group.promptIds.push(id)
    for (const alias of [id, String(prompt.identifier ?? ''), String(prompt.name ?? '')].filter(Boolean)) {
      const refGroup = pendingRefs.find((pending) => pending.promptId === alias)
      if (refGroup && refGroup.groupId !== groupId) {
        const previous = groupId ? groupList.get(groupId) : undefined
        if (previous) previous.promptIds = previous.promptIds.filter((promptId) => promptId !== id)
        const target = groupList.get(refGroup.groupId)
        if (target && !target.promptIds.includes(id)) target.promptIds.push(id)
        const indexOfPrompt = prompts.findIndex((item) => item.id === id)
        if (indexOfPrompt >= 0) prompts[indexOfPrompt] = { ...prompts[indexOfPrompt], groupId: refGroup.groupId }
      }
    }
  }
  if (promptOrderEntries.length) {
    const orderIndex = new Map(promptOrderEntries.map((entry, index) => [String(entry.identifier ?? ''), index]))
    const sourceIndex = new Map(prompts.map((prompt, index) => [prompt.id, index]))
    prompts.sort((a, b) => (orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER) || (sourceIndex.get(a.id) ?? 0) - (sourceIndex.get(b.id) ?? 0))
    const promptIndex = new Map(prompts.map((prompt, index) => [prompt.id, index]))
    for (const group of groupList.values()) group.promptIds.sort((a, b) => (promptIndex.get(a) ?? Number.MAX_SAFE_INTEGER) - (promptIndex.get(b) ?? Number.MAX_SAFE_INTEGER))
  }
  const groups = [...groupList.values()].filter((group) => group.promptIds.length > 0 || importedGroupIds.has(group.id))
  return { prompts, groups }
}

function presetGroups(preset: StoryPreset, prompts = preset.prompts ?? []): StoryPresetGroup[] {
  if (preset.groups?.length) return preset.groups
  return prompts.length ? [{ id: `${preset.id}-default-group`, name: '预设头部', enabled: true, promptIds: prompts.map((prompt) => prompt.id) }] : []
}

function restorePresetGroups(preset: StoryPreset): StoryPreset {
  const layout = readPresetLayout(preset.raw)
  const needsGroupMigration = !preset.groups?.length || layout.groups.length > preset.groups.length || Boolean(preset.groups?.some((group) => group.name === '未分组'))
  const rawHasPromptOrder = Boolean(preset.raw && typeof preset.raw === 'object' && Array.isArray((preset.raw as Record<string, unknown>).prompt_order))
  const needsPromptOrderMigration = preset.promptOrderVersion !== 1 && rawHasPromptOrder
  if (!needsGroupMigration && !needsPromptOrderMigration) return preset
  if (!layout.prompts.length) return preset
  const oldPrompts = new Map((preset.prompts ?? []).map((prompt) => [prompt.id, prompt]))
  const prompts = layout.prompts.map((prompt) => {
    const oldPrompt = oldPrompts.get(prompt.id)
    return { ...prompt, ...oldPrompt, enabled: needsPromptOrderMigration ? prompt.enabled : oldPrompt?.enabled ?? prompt.enabled, groupId: prompt.groupId }
  })
  const instructions = prompts.filter((prompt) => prompt.enabled && !prompt.marker).map((prompt) => prompt.content).filter(Boolean).join('\n\n')
  return { ...preset, prompts, groups: needsGroupMigration ? layout.groups : preset.groups, instructions, promptOrderVersion: 1 }
}

function activePromptInstructions(preset: StoryPreset) {
  if (!preset.prompts?.length) return preset.instructions
  const groupEnabledByPrompt = new Map(presetGroups(preset).flatMap((group) => group.promptIds.map((id) => [id, group.enabled] as const)))
  return preset.prompts.filter((prompt) => prompt.enabled && !prompt.marker && prompt.content.trim() && (prompt.groupId ? groupEnabledByPrompt.get(prompt.id) !== false : true)).map((prompt) => `【${prompt.name}】\n${prompt.content.trim()}`).join('\n\n')
}

function messageTime() { return new Date().toISOString() }

const storyHtmlTags = new Set(['a', 'article', 'aside', 'b', 'blockquote', 'br', 'center', 'cite', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'li', 'main', 'mark', 'nav', 'ol', 'p', 'pre', 's', 'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'th', 'thead', 'time', 'tr', 'u', 'ul'])
const storySafeStyleProperties = ['align-items', 'animation', 'animation-delay', 'animation-duration', 'animation-iteration-count', 'animation-name', 'animation-timing-function', 'background', 'background-color', 'background-image', 'background-position', 'background-repeat', 'background-size', 'border', 'border-bottom', 'border-color', 'border-radius', 'border-style', 'border-width', 'box-shadow', 'box-sizing', 'color', 'content', 'cursor', 'display', 'flex', 'flex-direction', 'flex-wrap', 'font-family', 'font-size', 'font-style', 'font-weight', 'gap', 'height', 'justify-content', 'left', 'letter-spacing', 'line-height', 'margin', 'margin-bottom', 'margin-left', 'margin-right', 'margin-top', 'max-height', 'max-width', 'min-height', 'min-width', 'object-fit', 'opacity', 'overflow', 'overflow-wrap', 'overflow-x', 'overflow-y', 'padding', 'padding-bottom', 'padding-left', 'padding-right', 'padding-top', 'pointer-events', 'position', 'right', 'text-align', 'text-decoration', 'text-shadow', 'top', 'transform', 'transition', 'vertical-align', 'white-space', 'width', 'word-break', 'z-index']
function StoryContent({ content, characterName }: { content: string; characterName: string }) {
  const scopeClass = `story-rich-${useId().replace(/[^\w-]/g, '')}`
  const rootSelector = `.story-message-content.${scopeClass}`
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => new Set())
  let expanded = content
    .replace(/\{\{\s*char(?:IfNotGroup)?\s*\}\}/gi, characterName)
    .replace(/\{\{\s*user\s*\}\}/gi, '我')
    .replace(/\{\{\s*newline\s*\}\}/gi, '\n')
  if (typeof DOMParser === 'undefined') return <div className={`story-message-content ${scopeClass}`}>{expanded}</div>
  expanded = expanded.replace(/^\s*```(?:html|xhtml|xml)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i, '$1')
  if (/&lt;\/?(?:[a-z][\w-]*)(?:\s|&gt;)/i.test(expanded)) {
    const decoder = window.document.createElement('textarea')
    decoder.innerHTML = expanded
    expanded = decoder.value
  }
  if (!/<\/?(?:[a-z][\w-]*)(?:\s|\/?>)/i.test(expanded)) return <div className={`story-message-content ${scopeClass}`}>{expanded}</div>
  const styleBlocks = Array.from(expanded.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi), (match) => match[1])
  expanded = expanded.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '')
  const parsedDocument = new DOMParser().parseFromString(expanded, 'text/html')
  const sanitizeDeclarations = (declarations: string) => {
    const declarationElement = window.document.createElement('span')
    declarationElement.setAttribute('style', declarations)
    const safe = storySafeStyleProperties.flatMap((property) => {
      let value = declarationElement.style.getPropertyValue(property).trim()
      if (property === 'position' && value === 'fixed') value = 'absolute'
      return value && !/(?:url\s*\(|expression\s*\(|javascript:|@import)/i.test(value) ? [`${property}:${value}`] : []
    })
    for (const property of Array.from({ length: declarationElement.style.length }, (_, index) => declarationElement.style.item(index))) {
      const value = declarationElement.style.getPropertyValue(property).trim()
      if (/^--[\w-]+$/.test(property) && value && !/[{};]/.test(value) && !/(?:url\s*\(|expression\s*\(|javascript:|@import)/i.test(value)) safe.push(`${property}:${value}`)
    }
    return safe.join(';')
  }
  const keyframeRules: string[] = []
  const fontImports: string[] = []
  const scopedStyles = styleBlocks.flatMap((style) => {
    const css = style.replace(/@import\s+(?:url\()?['"]?(https:\/\/fontsapi\.zeoseven\.com\/[^)'";\s]+\.css)['"]?\)?\s*;/gi, (_whole, url: string) => {
      fontImports.push(`@import url("${url}");`)
      return ''
    })
    const withoutKeyframes = css.replace(/@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/gi, (_whole, name: string, frames: string) => {
      const safeFrames = Array.from(frames.matchAll(/([^{}]+)\{([^{}]*)\}/g), (frame) => `${frame[1].trim()}{${sanitizeDeclarations(frame[2])}}`).filter((frame) => !frame.endsWith('{}')).join('')
      if (safeFrames) keyframeRules.push(`@keyframes ${name}{${safeFrames}}`)
      return ''
    })
    const rewriteRules = (rules: string) => Array.from(rules.matchAll(/([^{}]+)\{([^{}]*)\}/g), (match) => {
      const declarations = sanitizeDeclarations(match[2])
      if (!declarations) return ''
      return match[1].split(',').flatMap((selector) => {
        const trimmed = selector.trim()
        if (!trimmed || /[{}@]/.test(trimmed)) return []
        if (/^(?::root|html|body)(?:\s|$)/i.test(trimmed)) return [`${rootSelector}${trimmed.replace(/^(?::root|html|body)/i, '')}{${declarations}}`]
        return [`${rootSelector} ${trimmed}{${declarations}}`]
      }).join('\n')
    }).filter(Boolean).join('\n')
    const mediaRules: string[] = []
    const withoutMedia = withoutKeyframes.replace(/@media\s*([^{}]+)\{((?:[^{}]|\{[^{}]*\})*)\}/gi, (_whole, condition: string, rules: string) => {
      const scoped = rewriteRules(rules)
      if (scoped) mediaRules.push(`@media ${condition.trim()}{${scoped}}`)
      return ''
    })
    return [rewriteRules(withoutMedia), ...mediaRules].filter(Boolean).join('\n')
  }).join('\n')
  const renderNode = (node: Node, key: string, accordionId?: string, preserveWhitespace = false): ReactNode => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      if (preserveWhitespace) return text
      if (!text.trim()) return null
      if (!/[\r\n]/.test(text)) return text
      const lines = text.split(/\r\n?|\n/).map((line) => line.trim())
      let first = 0
      let last = lines.length - 1
      while (first <= last && !lines[first]) first++
      while (last >= first && !lines[last]) last--
      // Keep intentional blank lines inside character-card HTML. They often
      // separate paragraphs in SillyTavern greetings; dropping empty lines
      // made the text run together in the story card.
      return lines.slice(first, last + 1).flatMap((line, index) => index === 0 ? [line] : [createElement('br', { key: `${key}-newline-${index}` }), line])
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null
    const element = node as Element
    const tag = element.tagName.toLowerCase()
    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object') return null
    const isAccordion = element.classList.contains('section-item')
    const currentAccordionId = isAccordion ? key : accordionId
    const isOpen = currentAccordionId ? expandedSections.has(currentAccordionId) : false
    const isAccordionHeader = element.classList.contains('section-header') && Boolean(accordionId)
    const isAccordionContent = element.classList.contains('section-content') && Boolean(accordionId)
    const keepWhitespace = preserveWhitespace || tag === 'pre' || tag === 'code'
    const children = Array.from(element.childNodes).map((child, index) => {
      if (child.nodeType === Node.ELEMENT_NODE && (child as Element).classList.contains('toggle-icon') && isAccordionHeader) {
        return createElement('span', { key: `${key}-${index}`, className: (child as Element).getAttribute('class') ?? 'toggle-icon' }, isOpen ? '收起' : '展开')
      }
      return renderNode(child, `${key}-${index}`, currentAccordionId, keepWhitespace)
    })
    if (!storyHtmlTags.has(tag)) return children
    const originalClass = element.getAttribute('class') ?? ''
    const props: Record<string, unknown> = { key, className: originalClass }
    if (tag === 'pre' || tag === 'code') props.style = { whiteSpace: 'pre-wrap' }
    if (isAccordion) props.className = `${originalClass}${isOpen ? ' is-open' : ''}`.trim()
    if (isAccordionHeader && currentAccordionId) {
      props.onPointerDown = (event: PointerEvent) => event.stopPropagation()
      props.onClick = () => setExpandedSections((previous) => {
        const next = new Set(previous)
        if (next.has(currentAccordionId)) next.delete(currentAccordionId)
        else next.add(currentAccordionId)
        return next
      })
    }
    if (isAccordionContent) props.style = { display: isOpen ? 'block' : 'none' }
    if (tag === 'a') {
      const href = element.getAttribute('href') ?? ''
      try {
        const url = new URL(href, window.location.href)
        if (['http:', 'https:', 'mailto:'].includes(url.protocol)) {
          props.href = url.href
          props.target = '_blank'
          props.rel = 'noopener noreferrer'
        }
      } catch { /* Ignore unsafe or malformed links. */ }
    }
    if (tag === 'img') {
      const source = element.getAttribute('src') ?? ''
      if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(source)) props.src = source
      else {
        try { const url = new URL(source, window.location.href); if (['http:', 'https:'].includes(url.protocol)) props.src = url.href } catch { /* Ignore unsafe or malformed image URLs. */ }
      }
      props.alt = element.getAttribute('alt') ?? ''
      props.loading = 'lazy'
    }
    const rawStyle = element.getAttribute('style')
    if (rawStyle && !isAccordionContent) {
      const safeStyle: Record<string, string> = {}
      for (const property of storySafeStyleProperties) {
        const styleElement = parsedDocument.createElement('span')
        styleElement.setAttribute('style', rawStyle)
        let value = styleElement.style.getPropertyValue(property).trim()
        if (property === 'position' && value === 'fixed') value = 'absolute'
        if (value && !/(?:url\s*\(|expression\s*\(|javascript:|@import)/i.test(value)) safeStyle[property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = value
      }
      if (Object.keys(safeStyle).length) props.style = safeStyle as CSSProperties
    }
    return createElement(tag, props, ...children)
  }
  const rendered = Array.from(parsedDocument.body.childNodes).map((node, index) => renderNode(node, `story-rich-${index}`))
  if (scopedStyles || keyframeRules.length || fontImports.length) rendered.unshift(createElement('style', { key: 'story-sanitized-inline-styles' }, `${fontImports.join('\n')}\n${scopedStyles}\n${keyframeRules.join('\n')}`))
  return <div className={`story-message-content ${scopeClass}`}>{rendered}</div>
}

function StoryGreetingCarousel({ greetings, characterName, activeIndex, onIndexChange }: { greetings: string[]; characterName: string; activeIndex: number; onIndexChange: (index: number) => void }) {
  const pageIndex = Math.max(0, Math.min(activeIndex, greetings.length - 1))
  return <>
    <div className="story-greeting-page"><StoryContent content={greetings[pageIndex]} characterName={characterName}/></div>
    <div className="story-greeting-pagination" aria-label={`开场白 ${pageIndex + 1} / ${greetings.length}`}>
      <button type="button" aria-label="上一条开场白" disabled={pageIndex === 0} onClick={() => onIndexChange(Math.max(0, pageIndex - 1))}><ChevronLeft size={21}/></button>
      <span>{pageIndex + 1} / {greetings.length}</span>
      <button type="button" aria-label="下一条开场白" disabled={pageIndex === greetings.length - 1} onClick={() => onIndexChange(Math.min(greetings.length - 1, pageIndex + 1))}><ChevronRight size={21}/></button>
    </div>
  </>
}

export default function StoryApp({ onBack, onOpenWechat }: { onBack: () => void; onOpenWechat: (target: ChatTarget) => void }) {
  const [roles, setRoles] = useState<StoryRole[]>(loadRoles)
  const [selectedRoleId, setSelectedRoleId] = useState(() => {
    try { return localStorage.getItem(ACTIVE_STORY_ROLE_KEY) ?? '' } catch { return '' }
  })
  const [greetingPageIndex, setGreetingPageIndex] = useState(() => readStoryGreetingPage(selectedRoleId || roles[0]?.id || ''))
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null)
  const [data, setData] = useState<StoryCharacterData>({ messages: [], worldbooks: [], presets: [] })
  const [tab, setTab] = useState<StoryTab>('剧情')
  const [storyActionsOpen, setStoryActionsOpen] = useState(false)
  const [saveManagerOpen, setSaveManagerOpen] = useState(false)
  const [deleteSelectionMode, setDeleteSelectionMode] = useState(false)
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(() => new Set())
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [successNotice, setSuccessNotice] = useState('')
  const [presetsReady, setPresetsReady] = useState(false)
  const [storyDataReady, setStoryDataReady] = useState(false)
  const [loadedStoryRoleId, setLoadedStoryRoleId] = useState('')
  const [storyScrollRestoredRoleId, setStoryScrollRestoredRoleId] = useState('')
  const [error, setError] = useState('')
  const [worldbookDraft, setWorldbookDraft] = useState<StoryWorldbook | null>(null)
  const [worldbookEntryDraft, setWorldbookEntryDraft] = useState<{ bookId: string; entry: NonNullable<StoryWorldbook['entries']>[number] } | null>(null)
  const [expandedPresetId, setExpandedPresetId] = useState<string | null>(null)
  const [expandedPresetGroups, setExpandedPresetGroups] = useState<Set<string>>(() => new Set())
  const [groupDraft, setGroupDraft] = useState<{ presetId: string; groupId: string; name: string } | null>(null)
  const [promptDraft, setPromptDraft] = useState<{ presetId: string; prompt: StoryPresetPrompt } | null>(null)
  const [promptMenu, setPromptMenu] = useState<{ presetId: string; promptId: string } | null>(null)
  const [regexDraft, setRegexDraft] = useState<{ presetId: string; rule: StoryPresetRegexRule } | null>(null)
  const [regexMenu, setRegexMenu] = useState<{ presetId: string; ruleId: string } | null>(null)
  const [draggingRegexId, setDraggingRegexId] = useState<string | null>(null)
  const [draggingPromptId, setDraggingPromptId] = useState<string | null>(null)
  const [messageMenuId, setMessageMenuId] = useState<string | null>(null)
  const [messageDraft, setMessageDraft] = useState<{ id: string; content: string } | null>(null)
  const [expandedWorldbookId, setExpandedWorldbookId] = useState<string | null>(null)
  const [expandedWorldbookEntries, setExpandedWorldbookEntries] = useState<Set<string>>(() => new Set())
  const [expandedCardRegexRules, setExpandedCardRegexRules] = useState<Set<string>>(() => new Set())
  const storyTranscriptRef = useRef<HTMLElement | null>(null)
  const pendingStoryScrollToLatestRoleId = useRef('')
  const successNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const promptDragTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastPromptDragTarget = useRef<string | null>(null)
  const regexDragTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastRegexDragTarget = useRef<string | null>(null)
  const messagePressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const roleCardTap = useRef<{ id: string; count: number; at: number }>({ id: '', count: 0, at: 0 })
  const cardInput = useRef<HTMLInputElement>(null)
  const presetInput = useRef<HTMLInputElement>(null)
  const role = useMemo(() => roles.find((item) => item.id === selectedRoleId) ?? roles[0], [roles, selectedRoleId])
  const selectStoryRole = (id: string) => {
    setSelectedRoleId(id)
    try {
      if (id) localStorage.setItem(ACTIVE_STORY_ROLE_KEY, id)
      else localStorage.removeItem(ACTIVE_STORY_ROLE_KEY)
    } catch { /* Keep the selected role for this screen even if storage is unavailable. */ }
  }
  const showSuccessNotice = (message: string) => {
    if (successNoticeTimer.current) clearTimeout(successNoticeTimer.current)
    setSuccessNotice(message)
    successNoticeTimer.current = setTimeout(() => {
      setSuccessNotice((current) => current === message ? '' : current)
      successNoticeTimer.current = null
    }, 2600)
  }
  const editingRole = roles.find((item) => item.id === editingRoleId)
  const selectedPreset = data.presets.find((preset) => preset.id === data.activePresetId)
  const handleRoleCardTap = (item: StoryRole) => {
    if (role && storyTranscriptRef.current) rememberStoryScrollPosition(role.id, storyTranscriptRef.current.scrollTop)
    const now = Date.now()
    const previous = roleCardTap.current
    const count = previous.id === item.id && now - previous.at < 750 ? previous.count + 1 : 1
    roleCardTap.current = { id: item.id, count, at: now }
    selectStoryRole(item.id)
    if (count >= 3) {
      roleCardTap.current = { id: '', count: 0, at: 0 }
      setEditingRoleId(item.id)
    }
  }

  const greetingRoleId = useRef(role?.id)
  useEffect(() => {
    if (!role) return
    if (greetingRoleId.current !== role.id) {
      greetingRoleId.current = role.id
      setGreetingPageIndex(0)
      rememberStoryGreetingPage(role.id, 0)
      return
    }
    rememberStoryGreetingPage(role.id, greetingPageIndex)
  }, [role?.id, greetingPageIndex])

  useEffect(() => {
    setSuccessNotice('')
    if (successNoticeTimer.current) {
      clearTimeout(successNoticeTimer.current)
      successNoticeTimer.current = null
    }
  }, [role?.id])

  useLayoutEffect(() => {
    if (!role || tab !== '剧情' || !storyDataReady || loadedStoryRoleId !== role.id) return
    const savedScrollTop = storyScrollPositions.get(role.id) ?? 0
    if (storyTranscriptRef.current) storyTranscriptRef.current.scrollTop = savedScrollTop
    setStoryScrollRestoredRoleId(role.id)
  }, [role?.id, storyDataReady, loadedStoryRoleId, tab])

  useLayoutEffect(() => {
    if (!role || tab !== '剧情' || !storyDataReady || loadedStoryRoleId !== role.id || pendingStoryScrollToLatestRoleId.current !== role.id) return
    const transcript = storyTranscriptRef.current
    if (!transcript) return
    pendingStoryScrollToLatestRoleId.current = ''
    transcript.scrollTop = transcript.scrollHeight
    rememberStoryScrollPosition(role.id, transcript.scrollTop)
    const frame = requestAnimationFrame(() => {
      if (storyTranscriptRef.current !== transcript) return
      transcript.scrollTop = transcript.scrollHeight
      rememberStoryScrollPosition(role.id, transcript.scrollTop)
    })
    return () => cancelAnimationFrame(frame)
  }, [data.messages, role?.id, storyDataReady, loadedStoryRoleId, tab])

  useEffect(() => {
    const refresh = () => setRoles(loadRoles())
    window.addEventListener('mira-role-updated', refresh)
    return () => window.removeEventListener('mira-role-updated', refresh)
  }, [])
  useEffect(() => {
    const rolesNeedingWorldbookSync = roles.filter((item) => item.sillyTavernCard && !(item.cardWorldbookIds?.length))
    if (!rolesNeedingWorldbookSync.length) return
    let cancelled = false
    void Promise.all(rolesNeedingWorldbookSync.map(async (item) => {
      const storyBooks = (await loadStoryCharacterDataPersistent(item.id)).worldbooks
      return { role: item, books: storyBooks.map((book) => toWechatWorldbook(book, item.name)).filter((book) => book.entries.length > 0) }
    })).then(async (result) => {
      if (cancelled) return
      const updates = result.filter((item) => item.books.length > 0)
      if (!updates.length) return
      const importedIds = await saveImportedCharacterWorldbooks(updates.flatMap((item) => item.books))
      let cursor = 0
      const nextRoles = roles.map((item) => {
        const update = updates.find((candidate) => candidate.role.id === item.id)
        if (!update) return item
        const ids = importedIds.slice(cursor, cursor + update.books.length)
        cursor += update.books.length
        const titles = update.books.map((book) => book.title)
        return { ...item, cardWorldbookIds: ids, cardWorldbookTitles: titles, worldbookIds: [...new Set([...(item.worldbookIds ?? []), ...ids])] }
      })
      localStorage.setItem(ROLES_KEY, JSON.stringify(nextRoles))
      setRoles(nextRoles)
      for (const update of updates) {
        const updatedRole = nextRoles.find((item) => item.id === update.role.id)
        if (updatedRole) window.dispatchEvent(new CustomEvent('mira-role-updated', { detail: updatedRole }))
      }
    }).catch((cause) => {
      if (cancelled) return
      setError(`角色卡世界书同步到微信读书失败：${cause instanceof Error ? cause.message : '设备存储空间可能不足'}`)
    })
    return () => { cancelled = true }
  }, [roles])
  useEffect(() => () => {
    if (messagePressTimer.current) clearTimeout(messagePressTimer.current)
    if (successNoticeTimer.current) clearTimeout(successNoticeTimer.current)
  }, [])
  useEffect(() => () => { if (regexDragTimer.current) clearTimeout(regexDragTimer.current) }, [])
  useEffect(() => {
    if (!roles.length) { selectStoryRole(''); setData({ messages: [], worldbooks: [], presets: [] }); setLoadedStoryRoleId(''); setPresetsReady(true); setStoryDataReady(true); return }
    if (!roles.some((item) => item.id === selectedRoleId)) selectStoryRole(roles[0].id)
  }, [roles, selectedRoleId])
  useEffect(() => {
    let cancelled = false
    setPresetsReady(false)
    setStoryDataReady(false)
    setLoadedStoryRoleId('')
    if (role) {
      setData(loadStoryCharacterData(role.id))
      void loadStoryCharacterDataPersistent(role.id).then((stored) => {
        if (cancelled) return
        const restoredData = { ...stored, presets: [] }
        setData((current) => ({ ...restoredData, presets: current.presets }))
        setLoadedStoryRoleId(role.id)
        setStoryDataReady(true)
      }).catch((cause) => {
        if (!cancelled) { setLoadedStoryRoleId(role.id); setError(`剧情数据读取失败：${cause instanceof Error ? cause.message : '请检查本地保存位置'}`) }
      })
      void loadSharedStoryPresetsPersistent().then((persistentPresets) => {
        if (cancelled) return
        const restored = persistentPresets.map((preset) => { try { return restorePresetGroups(preset) } catch { return preset } })
        // The shared library is independent of the selected character. A chat
        // save while IndexedDB is loading must not prevent this character from
        // receiving the shared prompts and regex rules.
        setData((current) => ({ ...current, presets: restored }))
        setPresetsReady(true)
        if (restored.some((preset, index) => preset !== persistentPresets[index] || preset.raw !== undefined || Boolean(preset.prompts?.length && preset.instructions))) void saveSharedStoryPresets(restored).catch(() => {})
      }).catch(() => { if (!cancelled) setPresetsReady(true) /* Keep the legacy localStorage data usable if IndexedDB is unavailable. */ })
    }
    else { setPresetsReady(true); setStoryDataReady(true) }
    setExpandedPresetId(null)
    setExpandedPresetGroups(new Set())
    setExpandedWorldbookId(null)
    return () => { cancelled = true }
  }, [role?.id])

  const commit = (next: StoryCharacterData) => {
    if (role) {
      const presetLibraryChanged = next.presets !== data.presets
      setData(next)
      void saveStoryCharacterData(role.id, next).then(() => setError('')).catch((cause) => {
        const message = cause instanceof Error ? cause.message : ''
        setError(/quota|storage|setItem/i.test(message)
          ? '剧情记录超出浏览器存储限额。请到“设置 → 我的设备 → 数据存储”选择本地文件夹，迁移后即可继续保存。'
          : `剧情数据保存失败：${message || '请检查本地保存位置和剩余空间'}`)
      })
      // Until the shared library has finished hydrating, `next.presets` may be
      // the legacy empty fallback. Never let a character/chat save overwrite
      // the durable library during that window.
      if (presetsReady && presetLibraryChanged) void saveSharedStoryPresets(next.presets).catch(() => setError('设备存储空间不足，预设数据保存失败。请清理设备存储后重试。'))
    }
  }

  const activatePreset = (presetId: string) => {
    if (presetId && !data.presets.some((preset) => preset.id === presetId)) return
    setExpandedPresetId(null)
    setRegexDraft(null)
    setRegexMenu(null)
    commit({ ...data, activePresetId: presetId || undefined })
  }

  const editStoryMessage = (message: StoryMessage) => {
    if (busy) return
    setMessageMenuId(null)
    setMessageDraft({ id: message.id, content: message.content })
  }

  const saveStoryMessage = () => {
    if (!messageDraft) return
    commit({ ...data, messages: data.messages.map((message) => message.id === messageDraft.id ? { ...message, content: messageDraft.content } : message) })
    setMessageDraft(null)
  }

  const deleteStoryMessage = (message: StoryMessage) => {
    if (busy) return
    if (!window.confirm('确定删除这条剧情消息吗？')) return
    commit({ ...data, messages: data.messages.filter((item) => item.id !== message.id) })
    setMessageMenuId(null)
  }

  const beginNewStorySave = () => {
    if (busy) return
    const proposedName = `存档 ${new Date().toLocaleString('zh-CN', { hour12: false })}`
    const name = window.prompt('请输入新存档名称', proposedName)?.trim()
    if (!name) return
    const snapshot: StorySave = { id: uid('story-save'), name, createdAt: new Date().toISOString(), messages: [...data.messages] }
    commit({ ...data, saves: [snapshot, ...(data.saves ?? [])], messages: [] })
    setGreetingPageIndex(0)
    setStoryActionsOpen(false)
  }

  const loadStorySave = (save: StorySave) => {
    if (!window.confirm(`载入“${save.name}”并替换当前剧情记录吗？当前记录会自动保存为一个存档。`)) return
    const saves = [...(data.saves ?? [])]
    if (data.messages.length) saves.unshift({ id: uid('story-save'), name: `切换前自动存档 ${new Date().toLocaleString('zh-CN', { hour12: false })}`, createdAt: new Date().toISOString(), messages: [...data.messages] })
    commit({ ...data, messages: [...save.messages], saves })
    setSaveManagerOpen(false)
    setGreetingPageIndex(0)
  }

  const renameStorySave = (save: StorySave) => {
    const name = window.prompt('重命名存档', save.name)?.trim()
    if (!name || name === save.name) return
    commit({ ...data, saves: (data.saves ?? []).map((item) => item.id === save.id ? { ...item, name } : item) })
  }

  const deleteStorySave = (save: StorySave) => {
    if (!window.confirm(`删除存档“${save.name}”？此操作无法撤销。`)) return
    commit({ ...data, saves: (data.saves ?? []).filter((item) => item.id !== save.id) })
  }

  const startMessageDeletion = () => {
    setStoryActionsOpen(false)
    setDeleteSelectionMode(true)
    setSelectedMessageIds(new Set())
  }

  const deleteSelectedMessages = () => {
    if (!selectedMessageIds.size || !window.confirm(`确定删除选中的 ${selectedMessageIds.size} 条消息吗？`)) return
    commit({ ...data, messages: data.messages.filter((item) => !selectedMessageIds.has(item.id)) })
    setSelectedMessageIds(new Set())
    setDeleteSelectionMode(false)
  }

  const startMessagePress = (messageId: string) => {
    if (busy) return
    if (messagePressTimer.current) clearTimeout(messagePressTimer.current)
    messagePressTimer.current = setTimeout(() => setMessageMenuId(messageId), 450)
  }

  const clearMessagePress = () => {
    if (messagePressTimer.current) clearTimeout(messagePressTimer.current)
    messagePressTimer.current = null
  }

  const importCard = async (file?: File) => {
    if (!file) return
    setError('')
    try {
      const card = await importSillyTavernCard(file)
      const id = uid('story-character')
      const sharedBookIds = card.worldbook ? await saveImportedCharacterWorldbooks([card.worldbook]) : []
      const imported: StoryRole = { id, name: card.name, birthday: '', note: '', appellation: '', persona: card.persona, photo: card.photo ?? '', worldbookIds: sharedBookIds, cardWorldbookIds: sharedBookIds, cardWorldbookTitles: card.worldbook ? [card.worldbook.title] : [], cardRegexRules: card.regexRules ?? [], sillyTavernCard: true, type: 'direct' }
      const nextRoles = [...loadRoles(), imported]
      localStorage.setItem(ROLES_KEY, JSON.stringify(nextRoles))
      setRoles(nextRoles)
      selectStoryRole(id)
      const worldbooks = card.worldbook ? [{ id: uid('story-book'), name: card.worldbook.title, content: '', entries: card.worldbook.entries.map(({ id: entryId, comment, keys, secondaryKeys, content, enabled, constant, selective, position, depth, insertionOrder, metadata }) => ({ id: entryId, comment, keys, secondaryKeys, content, enabled, constant, selective, position, depth, insertionOrder, probability: Number(metadata.probability) || 100, injectionRole: (metadata.role === 'user' || metadata.role === 'assistant' ? metadata.role : 'system') as 'system' | 'user' | 'assistant' })) }] : []
      const initial: StoryCharacterData = { messages: card.greeting ? [{ id: uid('story-message'), role: 'assistant', content: card.greeting, ...(card.greetings && card.greetings.length > 1 ? { alternatives: card.greetings.slice(1) } : {}), sentAt: messageTime() }] : [], worldbooks, presets: [] }
      setData(initial)
      await saveStoryCharacterData(id, initial)
      window.dispatchEvent(new CustomEvent('mira-role-updated', { detail: imported }))
      setTab('剧情')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '角色卡导入失败') }
  }

  const importPresets = async (files?: FileList | File[]) => {
    if (!files?.length || !role) return
    setError('')
    const imported: StoryPreset[] = []
    const errors: string[] = []
    for (const file of Array.from(files)) {
      try {
        const raw = JSON.parse(await file.text()) as unknown
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('不是有效的 SillyTavern JSON')
        const root = raw as Record<string, unknown>
        const { prompts, groups } = readPresetLayout(raw)
        if (!prompts.length) throw new Error('没有找到可导入的提示词条目')
        const instructions = prompts.filter((prompt) => prompt.enabled && !prompt.marker).map((prompt) => prompt.content).filter(Boolean).join('\n\n')
        const generationSettings = readPresetGenerationSettings(root)
        const preset: StoryPreset = {
          id: uid('preset'),
          name: typeof root.name === 'string' && root.name.trim() ? root.name.trim() : file.name.replace(/\.json$/i, ''),
          instructions,
          prompts,
          groups,
          regexRules: readPresetRegexRules(raw),
          generationSettings,
          promptOrderVersion: 1,
          ...(typeof root.temperature === 'number' && Number.isFinite(root.temperature) ? { temperature: root.temperature } : {}),
          raw,
        }
        imported.push(preset)
      } catch (cause) {
        errors.push(`${file.name}：${cause instanceof Error ? cause.message : '预设导入失败'}`)
      }
    }
    if (imported.length) {
      const presets = [...data.presets, ...imported]
      commit({ ...data, presets, activePresetId: imported[imported.length - 1].id })
      setExpandedPresetId(null)
    }
    setError(errors.length ? `已导入 ${imported.length} 份预设。${errors.join('；')}` : `已导入 ${imported.length} 份预设并保存到预设库。`)
  }

  const savePresetLibrary = async () => {
    if (!role || !selectedPreset) return
    if (!window.confirm(`将当前更改保存并覆盖本地预设“${selectedPreset.name}”，继续吗？`)) return
    try {
      await saveStoryCharacterData(role.id, data)
      await saveSharedStoryPresets(data.presets)
      showSuccessNotice('当前预设及正则已保存。')
    } catch (cause) { setError(cause instanceof Error ? `保存预设失败：${cause.message}` : '保存预设失败，请检查设备存储空间。') }
  }

  const renameSelectedPreset = () => {
    if (!selectedPreset) return
    const name = window.prompt('输入新的预设名称', selectedPreset.name)?.trim()
    if (!name || name === selectedPreset.name) return
    commit({ ...data, presets: data.presets.map((preset) => preset.id === selectedPreset.id ? { ...preset, name } : preset) })
  }

  const saveSelectedPresetAs = () => {
    if (!selectedPreset) return
    const name = window.prompt('为副本输入名称', `${selectedPreset.name} 副本`)?.trim()
    if (!name) return
    const duplicate: StoryPreset = {
      ...selectedPreset,
      id: uid('preset'),
      name,
      prompts: selectedPreset.prompts?.map((prompt) => ({ ...prompt })),
      groups: selectedPreset.groups?.map((group) => ({ ...group, promptIds: [...group.promptIds] })),
      regexRules: selectedPreset.regexRules?.map((rule) => ({ ...rule, placement: [...rule.placement], trimStrings: [...rule.trimStrings], extra: rule.extra ? { ...rule.extra } : undefined })),
      generationSettings: selectedPreset.generationSettings ? { ...selectedPreset.generationSettings } : undefined,
    }
    commit({ ...data, presets: [...data.presets, duplicate], activePresetId: duplicate.id })
  }

  const deleteSelectedPreset = () => {
    if (!selectedPreset || !window.confirm(`删除预设“${selectedPreset.name}”及其提示词和正则规则？`)) return
    const presets = data.presets.filter((preset) => preset.id !== selectedPreset.id)
    commit({ ...data, presets, activePresetId: presets[0]?.id })
  }

  const saveWorldbook = () => {
    if (!worldbookDraft || !worldbookDraft.name.trim()) { setError('请填写世界书名称'); return }
    const books = data.worldbooks.some((book) => book.id === worldbookDraft.id)
      ? data.worldbooks.map((book) => book.id === worldbookDraft.id ? { ...worldbookDraft, name: worldbookDraft.name.trim() } : book)
      : [...data.worldbooks, { ...worldbookDraft, name: worldbookDraft.name.trim() }]
    commit({ ...data, worldbooks: books })
    setWorldbookDraft(null)
    setError('')
  }

  const saveWorldbookEntry = () => {
    if (!worldbookEntryDraft) return
    const { bookId, entry } = worldbookEntryDraft
    commit({ ...data, worldbooks: data.worldbooks.map((book) => book.id === bookId ? { ...book, entries: book.entries?.some((item) => item.id === entry.id) ? book.entries.map((item) => item.id === entry.id ? entry : item) : [...(book.entries ?? []), entry] } : book) })
    setWorldbookEntryDraft(null)
  }

  const updateWorldbookEntry = (book: StoryWorldbook, entryId: string, update: Partial<NonNullable<StoryWorldbook['entries']>[number]>) => {
    commit({ ...data, worldbooks: data.worldbooks.map((item) => item.id === book.id ? { ...item, entries: (item.entries ?? []).map((entry) => entry.id === entryId ? { ...entry, ...update } : entry) } : item) })
  }

  const moveWorldbookEntry = (book: StoryWorldbook, entryId: string, direction: -1 | 1) => {
    const entries = [...(book.entries ?? [])]
    const index = entries.findIndex((entry) => entry.id === entryId)
    const target = index + direction
    if (index < 0 || target < 0 || target >= entries.length) return
    ;[entries[index], entries[target]] = [entries[target], entries[index]]
    commit({ ...data, worldbooks: data.worldbooks.map((item) => item.id === book.id ? { ...item, entries } : item) })
  }

  const copyWorldbookEntry = (book: StoryWorldbook, entry: NonNullable<StoryWorldbook['entries']>[number]) => {
    const entries = [...(book.entries ?? [])]
    const index = entries.findIndex((item) => item.id === entry.id)
    entries.splice(index + 1, 0, { ...entry, id: uid('story-entry'), comment: `${entry.comment || '未命名条目'} 副本`, keys: [...entry.keys], secondaryKeys: [...entry.secondaryKeys] })
    commit({ ...data, worldbooks: data.worldbooks.map((item) => item.id === book.id ? { ...item, entries } : item) })
  }

  const deleteWorldbookEntry = (book: StoryWorldbook, entryId: string) => {
    commit({ ...data, worldbooks: data.worldbooks.map((item) => item.id === book.id ? { ...item, entries: (item.entries ?? []).filter((entry) => entry.id !== entryId) } : item) })
  }

  const updatePresetPrompt = (preset: StoryPreset, promptId: string, update: Partial<StoryPresetPrompt>) => {
    const prompts = preset.prompts?.length ? preset.prompts : [{ id: 'legacy-instructions', name: '预设指令', role: 'system' as const, content: preset.instructions, enabled: true }]
    const updatedPrompts = prompts.map((prompt) => prompt.id === promptId ? { ...prompt, ...update } : prompt)
    const instructions = updatedPrompts.filter((prompt) => prompt.enabled && !prompt.marker).map((prompt) => prompt.content).filter(Boolean).join('\n\n')
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, prompts: updatedPrompts, instructions } : item) })
  }

  const updatePresetGroup = (preset: StoryPreset, groupId: string, update: Partial<StoryPresetGroup>) => {
    const prompts = preset.prompts ?? []
    const groups = presetGroups(preset, prompts)
    const nextGroups = groups.map((group) => group.id === groupId ? { ...group, ...update } : group)
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, groups: nextGroups } : item) })
  }

  const updatePresetRegexRule = (preset: StoryPreset, ruleId: string, update: Partial<StoryPresetRegexRule>) => {
    const regexRules = (preset.regexRules ?? []).map((rule) => rule.id === ruleId ? { ...rule, ...update } : rule)
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, regexRules } : item) })
  }

  const movePresetRegexRuleTo = (preset: StoryPreset, ruleId: string, targetId: string, after: boolean) => {
    if (ruleId === targetId) return
    const regexRules = [...(preset.regexRules ?? [])]
    const sourceIndex = regexRules.findIndex((rule) => rule.id === ruleId)
    if (sourceIndex < 0 || !regexRules.some((rule) => rule.id === targetId)) return
    const [moving] = regexRules.splice(sourceIndex, 1)
    const targetIndex = regexRules.findIndex((rule) => rule.id === targetId)
    regexRules.splice(targetIndex + (after ? 1 : 0), 0, moving)
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, regexRules } : item) })
  }

  const beginRegexDrag = (event: ReactPointerEvent<HTMLButtonElement>, rule: StoryPresetRegexRule) => {
    if (regexDragTimer.current) clearTimeout(regexDragTimer.current)
    const handle = event.currentTarget
    const pointerId = event.pointerId
    lastRegexDragTarget.current = null
    regexDragTimer.current = setTimeout(() => {
      setDraggingRegexId(rule.id)
      try { handle.setPointerCapture(pointerId) } catch { /* The pointer may have already left the handle. */ }
    }, 320)
  }

  const finishRegexDrag = () => {
    if (regexDragTimer.current) clearTimeout(regexDragTimer.current)
    regexDragTimer.current = null
    lastRegexDragTarget.current = null
    setDraggingRegexId(null)
  }

  const copyPresetRegexRule = (preset: StoryPreset, rule: StoryPresetRegexRule) => {
    const regexRules = [...(preset.regexRules ?? [])]
    const index = regexRules.findIndex((item) => item.id === rule.id)
    regexRules.splice(index + 1, 0, { ...rule, id: uid('preset-regex'), scriptName: `${rule.scriptName} 副本`, placement: [...rule.placement], trimStrings: [...rule.trimStrings], extra: rule.extra ? { ...rule.extra } : undefined })
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, regexRules } : item) })
    setRegexMenu(null)
  }

  const deletePresetRegexRule = (preset: StoryPreset, rule: StoryPresetRegexRule) => {
    if (!window.confirm(`删除正则规则“${rule.scriptName}”？`)) return
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, regexRules: (item.regexRules ?? []).filter((candidate) => candidate.id !== rule.id) } : item) })
    setRegexMenu(null)
  }

  const saveRegexDraft = () => {
    if (!regexDraft) return
    const preset = data.presets.find((item) => item.id === regexDraft.presetId)
    if (preset) {
      const exists = (preset.regexRules ?? []).some((rule) => rule.id === regexDraft.rule.id)
      const regexRules = exists ? (preset.regexRules ?? []).map((rule) => rule.id === regexDraft.rule.id ? regexDraft.rule : rule) : [...(preset.regexRules ?? []), regexDraft.rule]
      commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, regexRules } : item) })
    }
    setRegexDraft(null)
  }

  const updateCharacterRegexRule = (ruleId: string, update: Partial<StoryPresetRegexRule>) => {
    if (!role) return
    const updatedRole = { ...role, cardRegexRules: (role.cardRegexRules ?? []).map((rule) => rule.id === ruleId ? { ...rule, ...update } : rule) }
    const nextRoles = roles.map((item) => item.id === updatedRole.id ? updatedRole : item)
    try {
      localStorage.setItem(ROLES_KEY, JSON.stringify(nextRoles))
      setRoles(nextRoles)
      window.dispatchEvent(new CustomEvent('mira-role-updated', { detail: updatedRole }))
    } catch { setError('保存角色卡正则状态失败，请检查设备存储空间后重试') }
  }

  const renderCharacterRegexManager = () => {
    if (!role?.sillyTavernCard) return null
    const rules = role.cardRegexRules ?? []
    return <section className="story-manage-panel story-card-regex-panel"><header><div><strong>角色卡自带正则</strong><small>{rules.length ? `${rules.filter((rule) => rule.enabled).length}/${rules.length} 条启用 · 按卡片顺序执行` : '这张角色卡没有内嵌正则规则'}</small></div></header>{rules.length ? <div className="story-card-regex-list">{rules.map((rule, index) => {
      const expanded = expandedCardRegexRules.has(rule.id)
      const invalid = presetRegexError(rule.findRegex)
      return <article className={'story-card-regex-row' + (rule.enabled ? ' enabled' : ' disabled')} key={`${rule.id}-${index}`}><div className="story-card-regex-row-head"><button type="button" className="story-card-regex-name" aria-expanded={expanded} onClick={() => setExpandedCardRegexRules((current) => { const next = new Set(current); if (next.has(rule.id)) next.delete(rule.id); else next.add(rule.id); return next })}><strong>{rule.scriptName || `角色卡正则 ${index + 1}`}</strong></button><label><input type="checkbox" checked={rule.enabled} onChange={(event) => updateCharacterRegexRule(rule.id, { enabled: event.target.checked })}/>启用</label></div>{expanded && <div className="story-card-regex-details"><small>执行范围：{rule.placement.map((value) => value === 1 ? '用户输入' : value === 2 ? (rule.promptOnly ? '发给 AI 的上下文' : 'AI 回复') : `兼容范围 ${value}`).join('、') || '未设置'}</small><code>查找：{rule.findRegex || '（空）'}</code><code>替换：{rule.replaceString || '（空）'}</code>{invalid && <em>正则格式错误，执行时会跳过：{invalid}</em>}</div>}</article>
    })}</div> : <p className="story-manage-empty">未检测到角色卡自带的正则规则。</p>}</section>
  }

  const deletePresetGroup = (preset: StoryPreset, group: StoryPresetGroup) => {
    const promptCount = group.promptIds.length
    if (!window.confirm(`删除分组“${group.name}”及其中的 ${promptCount} 个条目？`)) return
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, groups: (item.groups ?? []).filter((candidate) => candidate.id !== group.id), prompts: (item.prompts ?? []).filter((prompt) => !group.promptIds.includes(prompt.id)) } : item) })
    setExpandedPresetGroups((current) => { const next = new Set(current); next.delete(`${preset.id}:${group.id}`); return next })
  }

  const addPresetGroup = (preset: StoryPreset) => {
    const prompts = preset.prompts ?? []
    const groups = presetGroups(preset, prompts)
    const group: StoryPresetGroup = { id: uid('preset-group'), name: '新分组', enabled: true, promptIds: [] }
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, groups: [...groups, group] } : item) })
    setExpandedPresetGroups((current) => new Set(current).add(`${preset.id}:${group.id}`))
    setGroupDraft({ presetId: preset.id, groupId: group.id, name: group.name })
  }

  const addPresetPrompt = (preset: StoryPreset, group: StoryPresetGroup) => {
    const prompt: StoryPresetPrompt = { id: uid('preset-prompt'), name: '新提示词', role: 'system', content: '', enabled: true, groupId: group.id }
    const prompts = [...(preset.prompts ?? []), prompt]
    const groups = presetGroups(preset, prompts).map((item) => item.id === group.id ? { ...item, promptIds: [...item.promptIds.filter((id) => id !== prompt.id), prompt.id] } : item)
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, prompts, groups } : item) })
    setPromptDraft({ presetId: preset.id, prompt })
  }

  const addStandalonePresetPrompt = (preset: StoryPreset) => {
    const prompt: StoryPresetPrompt = { id: uid('preset-prompt'), name: '新提示词', role: 'system', content: '', enabled: true }
    const prompts = [...(preset.prompts ?? []), prompt]
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, prompts } : item) })
    setPromptDraft({ presetId: preset.id, prompt })
  }

  const savePromptDraft = () => {
    if (!promptDraft) return
    const preset = data.presets.find((item) => item.id === promptDraft.presetId)
    if (preset) updatePresetPrompt(preset, promptDraft.prompt.id, {
      name: promptDraft.prompt.name.trim() || '未命名条目',
      content: promptDraft.prompt.content,
      role: promptDraft.prompt.role,
    })
    setPromptDraft(null)
  }

  const removePresetPrompt = (preset: StoryPreset, prompt: StoryPresetPrompt) => {
    if (!window.confirm(`删除条目“${prompt.name}”？`)) return
    const prompts = (preset.prompts ?? []).filter((item) => item.id !== prompt.id)
    const groups = (preset.groups ?? []).map((group) => ({ ...group, promptIds: group.promptIds.filter((id) => id !== prompt.id) }))
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, prompts, groups } : item) })
    setPromptMenu(null)
  }

  const copyPresetPrompt = (preset: StoryPreset, prompt: StoryPresetPrompt) => {
    const copy: StoryPresetPrompt = { ...prompt, id: uid('preset-prompt'), name: `${prompt.name} 副本`, favorite: false }
    const prompts = [...(preset.prompts ?? [])]
    const sourceIndex = prompts.findIndex((item) => item.id === prompt.id)
    prompts.splice(sourceIndex < 0 ? prompts.length : sourceIndex + 1, 0, copy)
    const groups = (preset.groups ?? []).map((group) => group.id === prompt.groupId ? { ...group, promptIds: [...group.promptIds.slice(0, Math.max(0, group.promptIds.indexOf(prompt.id) + 1)), copy.id, ...group.promptIds.slice(Math.max(0, group.promptIds.indexOf(prompt.id) + 1))] } : group)
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, prompts, groups } : item) })
    setPromptMenu(null)
  }

  const movePresetPrompt = (preset: StoryPreset, promptId: string, targetId: string, after = false) => {
    if (promptId === targetId) return
    const prompts = [...(preset.prompts ?? [])]
    const sourceIndex = prompts.findIndex((item) => item.id === promptId)
    const targetIndex = prompts.findIndex((item) => item.id === targetId)
    if (sourceIndex < 0 || targetIndex < 0 || prompts[sourceIndex].groupId !== prompts[targetIndex].groupId) return
    const [moving] = prompts.splice(sourceIndex, 1)
    const adjustedTargetIndex = prompts.findIndex((item) => item.id === targetId)
    prompts.splice(adjustedTargetIndex + (after ? 1 : 0), 0, moving)
    const order = new Map(prompts.map((item, index) => [item.id, index]))
    const groups = (preset.groups ?? []).map((group) => ({ ...group, promptIds: [...group.promptIds].sort((a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER)) }))
    commit({ ...data, presets: data.presets.map((item) => item.id === preset.id ? { ...item, prompts, groups } : item) })
  }

  const beginPromptDrag = (event: ReactPointerEvent<HTMLButtonElement>, prompt: StoryPresetPrompt) => {
    if (promptDragTimer.current) clearTimeout(promptDragTimer.current)
    const handle = event.currentTarget
    const pointerId = event.pointerId
    lastPromptDragTarget.current = null
    promptDragTimer.current = setTimeout(() => {
      setDraggingPromptId(prompt.id)
      try { handle.setPointerCapture(pointerId) } catch { /* The pointer may have already left the handle. */ }
    }, 320)
  }

  const finishPromptDrag = () => {
    if (promptDragTimer.current) clearTimeout(promptDragTimer.current)
    promptDragTimer.current = null
    lastPromptDragTarget.current = null
    setDraggingPromptId(null)
  }

  const saveGroupName = () => {
    if (!groupDraft || !groupDraft.name.trim()) return
    const preset = data.presets.find((item) => item.id === groupDraft.presetId)
    if (preset) updatePresetGroup(preset, groupDraft.groupId, { name: groupDraft.name.trim() })
    setGroupDraft(null)
  }

  const renderWorldbook = (book: StoryWorldbook) => <article key={book.id} className="story-worldbook-card">
    <div className="story-worldbook-summary"><button type="button" className="story-worldbook-expand" aria-label={expandedWorldbookId === book.id ? '收起世界书' : '展开世界书'} onClick={() => setExpandedWorldbookId((current) => current === book.id ? null : book.id)}>{expandedWorldbookId === book.id ? <ChevronDown size={18}/> : <ChevronRight size={18}/>}</button><div><strong>{book.name}</strong><p>{book.content.slice(0, 100) || `${book.entries?.length ?? 0} 个条目`}</p></div><button type="button" className="story-worldbook-add" onClick={() => { setExpandedWorldbookId(book.id); setWorldbookEntryDraft({ bookId: book.id, entry: { id: uid('story-entry'), comment: '', keys: [], secondaryKeys: [], content: '', enabled: true, constant: false, selective: false, position: 0, depth: 0, insertionOrder: 100, probability: 100, injectionRole: 'system' } }) }}><Plus size={15}/>条目</button><button type="button" aria-label={`编辑${book.name}`} onClick={() => setWorldbookDraft({ ...book })}><Settings2 size={16}/></button><button type="button" aria-label={`删除${book.name}`} onClick={() => commit({ ...data, worldbooks: data.worldbooks.filter((item) => item.id !== book.id) })}><Trash2 size={16}/></button></div>
    {expandedWorldbookId === book.id && <div className="story-worldbook-details">
      {book.content.trim() && <section className="story-worldbook-entry legacy"><strong>常驻设定</strong><small>整本世界书常驻注入</small><p>{book.content}</p></section>}
      {(book.entries ?? []).map((entry, index) => <section key={entry.id} className={`story-worldbook-entry ${entry.enabled ? 'enabled' : 'disabled'} ${expandedWorldbookEntries.has(entry.id) ? 'expanded' : ''}`}>
        <div className="story-worldbook-entry-head"><button type="button" className="story-worldbook-entry-expand" onClick={() => setExpandedWorldbookEntries((current) => { const next = new Set(current); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); return next })}>{expandedWorldbookEntries.has(entry.id) ? <ChevronDown size={17}/> : <ChevronRight size={17}/>}<strong>{entry.comment || '未命名条目'}</strong></button><button type="button" role="switch" aria-checked={entry.enabled} aria-label={`${entry.enabled ? '停用' : '启用'}${entry.comment}`} className={`story-worldbook-switch ${entry.enabled ? 'on' : ''}`} onClick={() => updateWorldbookEntry(book, entry.id, { enabled: !entry.enabled })}><span/></button><button type="button" aria-label="上移条目" disabled={index === 0} onClick={() => moveWorldbookEntry(book, entry.id, -1)}><ChevronDown className="story-worldbook-move-up" size={17}/></button><button type="button" aria-label="下移条目" disabled={index === (book.entries?.length ?? 0) - 1} onClick={() => moveWorldbookEntry(book, entry.id, 1)}><ChevronDown size={17}/></button><button type="button" aria-label="复制条目" onClick={() => copyWorldbookEntry(book, entry)}><Copy size={15}/></button><button type="button" aria-label="编辑条目" onClick={() => setWorldbookEntryDraft({ bookId: book.id, entry: { ...entry, keys: [...entry.keys], secondaryKeys: [...entry.secondaryKeys] } })}><Pencil size={15}/></button><button type="button" aria-label="删除条目" onClick={() => deleteWorldbookEntry(book, entry.id)}><Trash2 size={15}/></button></div>
        {expandedWorldbookEntries.has(entry.id) && <div className="story-worldbook-entry-body"><small>关键词：{entry.keys.join('、') || (entry.constant ? '常驻' : '未设置')}{entry.secondaryKeys.length ? ` · 次关键词：${entry.secondaryKeys.join('、')}` : ''}</small><p>{entry.content || '暂无内容'}</p><div className="story-worldbook-entry-meta"><span>{entry.constant ? '常驻' : entry.selective ? '关键词 + 次关键词' : '关键词触发'}</span><span>{entry.position === 4 ? `在深度 ${entry.depth ?? 0} 注入` : `注入位置 ${entry.position ?? 0}`}</span><span>顺序 {entry.insertionOrder ?? 100}</span></div></div>}
      </section>)}
      {!book.content.trim() && !book.entries?.length && <p>没有条目。点击右上角“条目”添加。</p>}
    </div>}
  </article>

  const renderPresetPrompt = (preset: StoryPreset, prompt: StoryPresetPrompt) => <div key={prompt.id} className={`story-prompt-item ${draggingPromptId === prompt.id ? 'dragging' : ''} ${promptMenu?.presetId === preset.id && promptMenu.promptId === prompt.id ? 'menu-open' : ''}`} data-prompt-row="true" data-prompt-id={prompt.id} data-prompt-preset-id={preset.id} data-prompt-group-id={prompt.groupId ?? ''} onPointerUp={finishPromptDrag} onPointerCancel={finishPromptDrag} onContextMenu={(event) => { if (draggingPromptId) event.preventDefault() }}>
    <button type="button" className="story-prompt-drag-handle" aria-label={`按住拖动${prompt.name}排序`} onPointerDown={(event) => beginPromptDrag(event, prompt)} onPointerMove={(event) => {
      if (draggingPromptId !== prompt.id) return
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-prompt-row="true"]')
      if (target?.dataset.promptPresetId !== preset.id || target.dataset.promptGroupId !== (prompt.groupId ?? '')) return
      const targetId = target.dataset.promptId
      if (!targetId) return
      const bounds = target.getBoundingClientRect()
      const after = event.clientY > bounds.top + bounds.height / 2
      const dragKey = `${targetId}:${after ? 'after' : 'before'}`
      if (lastPromptDragTarget.current === dragKey) return
      lastPromptDragTarget.current = dragKey
      movePresetPrompt(preset, prompt.id, targetId, after)
    }} onPointerUp={finishPromptDrag} onPointerCancel={finishPromptDrag} onClick={(event) => event.preventDefault()}><Grip size={18}/></button>
    <span className="story-prompt-kind" aria-hidden="true">{prompt.marker ? '⌖' : '✳'}</span>
    <strong className="story-prompt-name">{prompt.name}{prompt.favorite && <Star size={13} fill="currentColor"/>}</strong>
    <div className="story-prompt-actions">
      <button type="button" className="story-prompt-action" aria-label={`更多${prompt.name}操作`} onClick={() => setPromptMenu((current) => current?.presetId === preset.id && current.promptId === prompt.id ? null : { presetId: preset.id, promptId: prompt.id })}><MoreHorizontal size={20}/></button>
      {promptMenu?.presetId === preset.id && promptMenu.promptId === prompt.id && <div className="story-prompt-more-menu">
        <button type="button" onClick={() => copyPresetPrompt(preset, prompt)}><Copy size={14}/>复制</button>
        <button type="button" onClick={() => { updatePresetPrompt(preset, prompt.id, { favorite: !prompt.favorite }); setPromptMenu(null) }}><Star size={14}/>{prompt.favorite ? '取消收藏' : '收藏'}</button>
        <button type="button" className="danger" onClick={() => removePresetPrompt(preset, prompt)}><Trash2 size={14}/>删除</button>
      </div>}
      <button type="button" className="story-prompt-action" aria-label={`编辑${prompt.name}`} onClick={() => { setPromptMenu(null); setPromptDraft({ presetId: preset.id, prompt: { ...prompt } }) }}><Pencil size={17}/></button>
      <button type="button" role="switch" aria-checked={prompt.enabled} aria-label={`开关${prompt.name}`} className={`story-prompt-switch ${prompt.enabled ? 'on' : ''}`} onClick={() => updatePresetPrompt(preset, prompt.id, { enabled: !prompt.enabled })}><span/></button>
    </div>
  </div>

  const renderRegexManagerRow = (preset: StoryPreset, rule: StoryPresetRegexRule) => <article key={rule.id} className={`story-regex-manager-row ${rule.enabled ? 'enabled' : 'disabled'} ${draggingRegexId === rule.id ? 'dragging' : ''}`} data-regex-row="true" data-regex-id={rule.id} data-regex-preset-id={preset.id} onPointerUp={finishRegexDrag} onPointerCancel={finishRegexDrag} onContextMenu={(event) => { if (draggingRegexId) event.preventDefault() }}>
    <button type="button" className="story-regex-manager-drag" aria-label={`按住拖动${rule.scriptName}调整顺序`} onPointerDown={(event) => beginRegexDrag(event, rule)} onPointerMove={(event) => {
      if (draggingRegexId !== rule.id) return
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-regex-row="true"]')
      if (target?.dataset.regexPresetId !== preset.id) return
      const targetId = target.dataset.regexId
      if (!targetId) return
      const bounds = target.getBoundingClientRect()
      const after = event.clientY > bounds.top + bounds.height / 2
      const dragKey = `${targetId}:${after ? 'after' : 'before'}`
      if (lastRegexDragTarget.current === dragKey) return
      lastRegexDragTarget.current = dragKey
      movePresetRegexRuleTo(preset, rule.id, targetId, after)
    }} onPointerUp={finishRegexDrag} onPointerCancel={finishRegexDrag} onClick={(event) => event.preventDefault()}><Grip size={18}/></button>
    <strong className="story-regex-manager-name">{rule.scriptName || '未命名正则规则'}</strong>
    <button type="button" role="switch" aria-checked={rule.enabled} aria-label={`${rule.enabled ? '停用' : '启用'}正则规则${rule.scriptName}`} className={`story-prompt-switch ${rule.enabled ? 'on' : ''}`} onClick={() => updatePresetRegexRule(preset, rule.id, { enabled: !rule.enabled })}><span/></button>
    <button type="button" aria-label="更多正则规则操作" onClick={() => setRegexMenu((current) => current?.presetId === preset.id && current.ruleId === rule.id ? null : { presetId: preset.id, ruleId: rule.id })}><MoreHorizontal size={19}/></button>
    {regexMenu?.presetId === preset.id && regexMenu.ruleId === rule.id && <div className="story-regex-rule-menu"><button type="button" onClick={() => copyPresetRegexRule(preset, rule)}><Copy size={14}/>复制</button></div>}
    <button type="button" aria-label={`编辑正则规则${rule.scriptName}`} onClick={() => setRegexDraft({ presetId: preset.id, rule: { ...rule, placement: [...rule.placement], trimStrings: [...rule.trimStrings] } })}><Pencil size={17}/></button>
    <button type="button" aria-label={`删除正则规则${rule.scriptName}`} onClick={() => deletePresetRegexRule(preset, rule)}><Trash2 size={17}/></button>
  </article>

  const renderPreset = (preset: StoryPreset) => {
    const prompts = preset.prompts?.length ? preset.prompts : preset.instructions ? [{ id: 'legacy-instructions', name: '预设指令', role: 'system' as const, content: preset.instructions, enabled: true }] : []
    const groups = presetGroups(preset, prompts)
    const displayItems: Array<{ type: 'prompt'; prompt: StoryPresetPrompt } | { type: 'group'; group: StoryPresetGroup }> = []
    const emittedGroups = new Set<string>()
    for (const prompt of prompts) {
      const group = prompt.groupId ? groups.find((item) => item.id === prompt.groupId) : undefined
      if (!group) displayItems.push({ type: 'prompt', prompt })
      else if (!emittedGroups.has(group.id)) { emittedGroups.add(group.id); displayItems.push({ type: 'group', group }) }
    }
    for (const group of groups) if (!emittedGroups.has(group.id)) displayItems.push({ type: 'group', group })
    return <article key={preset.id} className="story-preset-card">
      <div className="story-preset-summary">
        <label><input type="radio" name="story-preset" checked={data.activePresetId === preset.id} onChange={() => activatePreset(preset.id)}/><span><strong>{preset.name}</strong><small>{prompts.length} 个条目 · {prompts.filter((prompt) => prompt.enabled && !prompt.marker).length} 个启用 · {(preset.regexRules ?? []).length} 条正则</small></span></label>
        <button type="button" className="story-preset-detail-toggle" onClick={() => setExpandedPresetId((current) => current === preset.id ? null : preset.id)}>{expandedPresetId === preset.id ? '收起详情' : `查看条目 (${prompts.length})`}</button>
        <button type="button" aria-label={`删除${preset.name}`} onClick={() => commit({ ...data, presets: data.presets.filter((item) => item.id !== preset.id), activePresetId: data.activePresetId === preset.id ? undefined : data.activePresetId })}><Trash2 size={16}/></button>
      </div>
      {expandedPresetId === preset.id && <div className="story-preset-details" onPointerDown={(event) => { if (!(event.target as HTMLElement).closest('.story-prompt-more-menu,.story-prompt-action[aria-label^="更多"]')) setPromptMenu(null) }}><div className="story-preset-add-actions"><button type="button" className="story-add-prompt" onClick={() => addStandalonePresetPrompt(preset)}><Plus size={14}/>添加条目</button><button type="button" className="story-add-group" onClick={() => addPresetGroup(preset)}><Plus size={14}/>添加分组</button></div>{displayItems.map((item) => {
        if (item.type === 'prompt') return renderPresetPrompt(preset, item.prompt)
        const { group } = item
        const groupKey = `${preset.id}:${group.id}`
        const isExpanded = expandedPresetGroups.has(groupKey)
        const groupPrompts = group.promptIds.map((id) => prompts.find((prompt) => prompt.id === id)).filter((prompt): prompt is StoryPresetPrompt => Boolean(prompt))
        const enabledCount = groupPrompts.filter((prompt) => prompt.enabled).length
        return <section className="story-prompt-group" key={group.id}>
          <header><button type="button" className="story-group-collapse" aria-label={isExpanded ? '收起分组' : '展开分组'} onClick={() => setExpandedPresetGroups((current) => { const next = new Set(current); if (next.has(groupKey)) next.delete(groupKey); else next.add(groupKey); return next })}>{isExpanded ? <ChevronDown size={18}/> : <ChevronRight size={18}/>}<strong>{group.name}</strong><small>({enabledCount}/{groupPrompts.length})</small></button><input aria-label={`启用分组${group.name}`} type="checkbox" checked={group.enabled} onChange={(event) => updatePresetGroup(preset, group.id, { enabled: event.target.checked })}/><button type="button" aria-label={`编辑分组${group.name}`} onClick={() => setGroupDraft({ presetId: preset.id, groupId: group.id, name: group.name })}><Pencil size={16}/></button><button type="button" aria-label={`删除分组${group.name}`} onClick={() => deletePresetGroup(preset, group)}><Trash2 size={17}/></button></header>
          {isExpanded && <div className="story-prompt-group-items">{groupPrompts.map((prompt) => renderPresetPrompt(preset, prompt))}<button type="button" className="story-add-prompt" onClick={() => addPresetPrompt(preset, group)}><Plus size={14}/>添加条目</button></div>}
        </section>
      })}</div>}
    </article>
  }

  const send = async (event?: FormEvent, promptOverride?: string, appendUserMessage = true, historyOverride?: StoryMessage[]) => {
    event?.preventDefault()
    const prompt = (promptOverride ?? draft).trim()
    if (!role || !prompt || busy || !storyDataReady) return
    const userMessage: StoryMessage | null = appendUserMessage ? { id: uid('story-message'), role: 'user', content: prompt, sentAt: messageTime() } : null
    const baseHistory = historyOverride ?? data.messages
    const beforeReply = userMessage ? [...baseHistory, userMessage] : baseHistory
    // Continue-generation uses an ephemeral user instruction for the API only;
    // it should not appear in the visible or persisted conversation history.
    const requestHistory = userMessage ? beforeReply : [...beforeReply, { id: uid('story-message'), role: 'user' as const, content: prompt, sentAt: messageTime() }]
    if (userMessage) pendingStoryScrollToLatestRoleId.current = role.id
    commit({ ...data, messages: beforeReply })
    if (appendUserMessage) setDraft('')
    setBusy(true)
    setError('')
    let apiLogId = ''
    let apiLogFinished = false
    let apiHttpStatus: number | undefined
    let regexWarnings: string[] = []
    const apiAbortController = new AbortController()
    const requestTimeout = setTimeout(() => apiAbortController.abort(), 90000)
    try {
      const config = JSON.parse(localStorage.getItem('mira-api-config') ?? 'null') as { apiUrl?: string; apiKey?: string; model?: string; temperature?: number } | null
      if (!config?.apiUrl?.trim() || !config.model?.trim()) throw new Error('请先在设置中配置 API 地址和模型')
      const base = config.apiUrl.trim().replace(/\/+$/, '')
      const endpoint = `${base.endsWith('/v1') ? base : `${base}/v1`}/chat/completions`
      const wechat = await loadWechatHistoryForCharacter(role.id)
      const activePreset = data.presets.find((preset) => preset.id === data.activePresetId)
      const activeRegexRules = [...(role.cardRegexRules ?? []), ...(activePreset?.regexRules ?? [])]
      const greetingMessage = requestHistory.find((message) => message.role === 'assistant' && message.alternatives?.length)
      const greetingOptions = greetingMessage ? [greetingMessage.content, ...(greetingMessage.alternatives ?? [])] : []
      const selectedGreeting = greetingOptions.length
        ? greetingOptions[Math.min(greetingPageIndex, greetingOptions.length - 1)]
        : undefined
      const rawStoryHistory = requestHistory.slice(-40).map((message) => ({
        role: message.role,
        // Alternate greetings are mutually exclusive starting messages. Send
        // only the page currently selected in the greeting carousel.
        content: greetingMessage?.id === message.id && selectedGreeting !== undefined ? selectedGreeting : message.content,
      }))
      const regexResult = applyPresetRegexRules(rawStoryHistory, activeRegexRules, true)
      regexWarnings = regexResult.errors
      const storyHistory = regexResult.messages
      const memoryContext = [...wechat, ...beforeReply].map((message) => message.content).join('\n').toLocaleLowerCase()
      const triggeredWorldbookEntries = data.worldbooks.flatMap((book) => (book.entries ?? []).flatMap((entry) => {
        if (!entry.enabled || !entry.content.trim() || Math.random() * 100 >= Math.min(100, Math.max(0, entry.probability ?? 100))) return []
        const matched = entry.keys.some((key) => key && memoryContext.includes(key.toLocaleLowerCase()))
        const secondaryMatched = !entry.selective || !entry.secondaryKeys.length || entry.secondaryKeys.some((key) => key && memoryContext.includes(key.toLocaleLowerCase()))
        return entry.constant || (matched && secondaryMatched) ? [{ bookName: book.name, ...entry, position: entry.position ?? 0, depth: entry.depth ?? 0, insertionOrder: entry.insertionOrder ?? 100, injectionRole: (entry.injectionRole ?? 'system') as 'system' | 'user' | 'assistant' }] : []
      })).sort((a, b) => a.insertionOrder - b.insertionOrder)
      const positionedWorldbookText = [
        ...data.worldbooks.filter((book) => book.content.trim()).map((book) => `【剧情专属世界书：${book.name}】\n${book.content.trim()}`),
        ...triggeredWorldbookEntries.filter((entry) => entry.position !== 4).map((entry) => `【剧情专属世界书：${entry.bookName}${entry.comment ? ` · ${entry.comment}` : ''}】\n${entry.content}`),
      ].join('\n\n')
      const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
        { role: 'system', content: `你正在扮演角色“${role.name}”，请遵循角色设定，以沉浸式互动小说方式推进剧情。不要替用户决定其行动或内心想法。\n\n角色设定：\n${role.persona || '请依据当前对话自然扮演角色。'}${activePreset ? `\n\n【SillyTavern 预设：${activePreset.name}】\n${activePromptInstructions(activePreset)}` : ''}${positionedWorldbookText ? `\n\n${positionedWorldbookText}` : ''}\n\n${TYPO_COMMUNICATION_GUIDANCE}` },
        ...(wechat.length ? [{ role: 'system' as const, content: `【与微信共享的角色记忆】以下是这个角色在微信聊天室中的近期对话。将其视为已经发生的共同经历，并在后续剧情中保持连续；不要逐字复述这些记录。\n${wechat.map((item) => `${item.role === 'user' ? '我' : role.name}：${item.content}`).join('\n')}` }] : []),
        { role: 'system', content: `${TYPO_COMMUNICATION_GUIDANCE}\n\n${MESSAGE_REFERENCE_GUIDANCE}` },
        ...storyHistory,
      ]
      const conversationStart = messages.length - storyHistory.length
      for (const entry of triggeredWorldbookEntries.filter((item) => item.position === 4)) {
        const insertionIndex = Math.max(conversationStart, messages.length - Math.max(0, entry.depth))
        messages.splice(insertionIndex, 0, { role: entry.injectionRole, content: `【剧情世界书：${entry.bookName}${entry.comment ? ` · ${entry.comment}` : ''}】\n${entry.content}` })
      }
      const presetApiSettings = Object.fromEntries(Object.entries(activePreset?.generationSettings ?? {}).filter(([key, value]) => API_PRESET_SETTING_KEYS.has(key) && value !== undefined))
      const configuredMaxTokens = activePreset?.generationSettings?.openai_max_tokens
      const configuredMaxLength = activePreset?.generationSettings?.max_length
      if (presetApiSettings.max_tokens === undefined && typeof configuredMaxTokens === 'number') presetApiSettings.max_tokens = configuredMaxTokens
      if (presetApiSettings.max_tokens === undefined && typeof configuredMaxLength === 'number') presetApiSettings.max_tokens = configuredMaxLength
      const configuredRepetitionPenalty = activePreset?.generationSettings?.rep_pen
      if (presetApiSettings.repetition_penalty === undefined && typeof configuredRepetitionPenalty === 'number') presetApiSettings.repetition_penalty = configuredRepetitionPenalty
      const requestBody = { model: config.model, temperature: activePreset?.generationSettings?.temperature ?? activePreset?.temperature ?? (Number.isFinite(config.temperature) ? config.temperature : 0.7), messages, ...presetApiSettings }
      apiLogId = startApiConsoleEntry({ model: config.model, endpoint, action: '剧情回复', requestMessages: messages.map((message) => ({ role: message.role as 'system' | 'user' | 'assistant', content: message.content })) })
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(config.apiKey?.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}) }, body: JSON.stringify(requestBody), signal: apiAbortController.signal })
      if (!response.ok) { apiHttpStatus = response.status; const detail = await response.text(); throw new Error(`API 请求失败（${response.status}）${detail ? `：${detail.slice(0, 220)}` : ''}`) }
      const payload = await response.json() as { choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }> }
      const rawContent = payload.choices?.[0]?.message?.content
      const generatedContent = typeof rawContent === 'string' ? rawContent.trim() : rawContent?.map((part) => part.text ?? '').join('').trim() ?? ''
      const responseRegexResult = applyPresetRegexRules([{ role: 'assistant', content: generatedContent }], activeRegexRules, false)
      regexWarnings.push(...responseRegexResult.errors)
      const content = responseRegexResult.messages[0]?.content.trim() ?? ''
      if (!content) throw new Error('API 返回内容为空')
      if (apiLogId) { finishApiConsoleEntry(apiLogId, { status: 'success', response: content }); apiLogFinished = true }
      pendingStoryScrollToLatestRoleId.current = role.id
      commit({ ...data, messages: [...beforeReply, { id: uid('story-message'), role: 'assistant', content, sentAt: messageTime() }] })
    } catch (cause) {
      const message = apiAbortController.signal.aborted
        ? '剧情请求等待超过 90 秒，已停止本次请求。请检查 API 服务是否可连接，或稍后重试。'
        : cause instanceof Error ? cause.message : '剧情生成失败'
      if (apiLogId && !apiLogFinished) { finishApiConsoleEntry(apiLogId, { status: 'error', error: message, httpStatus: apiHttpStatus }); apiLogFinished = true }
      setError(message)
      pendingStoryScrollToLatestRoleId.current = role.id
      commit({ ...data, messages: [...beforeReply, { id: uid('story-message'), role: 'assistant', content: `生成失败：${message}`, sentAt: messageTime() }] })
    } finally {
      clearTimeout(requestTimeout)
      setBusy(false)
      if (regexWarnings.length) setError((current) => `${current ? `${current}\n` : ''}未执行的正则规则：${regexWarnings.join('；')}`)
    }
  }

  const submitStoryComposer = (event: FormEvent) => {
    event.preventDefault()
    if (!role || busy || !storyDataReady) return
    const content = draft.trim()
    if (content) {
      pendingStoryScrollToLatestRoleId.current = role.id
      commit({ ...data, messages: [...data.messages, { id: uid('story-message'), role: 'user', content, sentAt: messageTime() }] })
      setDraft('')
      return
    }
    if (data.messages.length) void send(undefined, '请接续当前剧情自然发展。', false)
  }

  const regenerateStoryReply = () => {
    if (busy || !storyDataReady || !data.messages.length) return
    const lastAssistantIndex = data.messages.map((message) => message.role).lastIndexOf('assistant')
    const history = lastAssistantIndex >= 0 ? data.messages.slice(0, lastAssistantIndex) : data.messages
    setStoryActionsOpen(false)
    void send(undefined, '请重新生成上一条 AI 回复，保持角色设定和当前剧情连贯。', false, history)
  }

  const renderStoryMessage = (message: StoryMessage) => {
    const greetingOptions = [message.content, ...(message.alternatives ?? [])]
    const richHtml = message.role === 'assistant' && greetingOptions.some((content) => /class\s*=\s*["'][^"']*(?:magazine-container|particle-container|section-item)/i.test(content) || /&lt;[^&]*(?:magazine-container|particle-container|section-item)/i.test(content))
    return <article key={message.id} className={`story-message ${message.role} ${richHtml ? 'rich-content' : ''} ${messageMenuId === message.id ? 'menu-open' : ''} ${deleteSelectionMode ? 'selectable' : ''} ${selectedMessageIds.has(message.id) ? 'selected-for-delete' : ''}`} onPointerDown={() => startMessagePress(message.id)} onPointerUp={clearMessagePress} onPointerCancel={clearMessagePress} onPointerLeave={clearMessagePress} onContextMenu={(event) => { event.preventDefault(); clearMessagePress(); if (!busy && !deleteSelectionMode) setMessageMenuId(message.id) }}>
    {deleteSelectionMode && <button type="button" className="story-message-select" aria-label={selectedMessageIds.has(message.id) ? '取消选择消息' : '选择消息'} onPointerDown={(event) => event.stopPropagation()} onClick={() => setSelectedMessageIds((current) => { const next = new Set(current); if (next.has(message.id)) next.delete(message.id); else next.add(message.id); return next })}>{selectedMessageIds.has(message.id) && <Check size={15}/>}</button>}
    <div className="story-message-topline"><small>{message.role === 'user' ? '我' : role?.name}</small><button type="button" className="story-message-more" aria-label="消息操作" disabled={busy} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setMessageMenuId((current) => current === message.id ? null : message.id) }}><MoreHorizontal size={17}/></button></div>
    {greetingOptions.length > 1 ? <StoryGreetingCarousel greetings={greetingOptions} characterName={role?.name ?? ''} activeIndex={greetingPageIndex} onIndexChange={setGreetingPageIndex}/> : <StoryContent content={message.content} characterName={role?.name ?? ''}/>}
    {messageMenuId === message.id && <div className="story-message-actions-menu" onPointerDown={(event) => event.stopPropagation()}><button type="button" onClick={() => editStoryMessage(message)}><Pencil size={14}/>编辑</button><button type="button" className="danger" onClick={() => deleteStoryMessage(message)}><Trash2 size={14}/>删除</button></div>}
  </article>
  }

  if (editingRole) return <RoleEditorPage character={editingRole} onCancel={() => setEditingRoleId(null)} onSave={(updated) => { setRoles(loadRoles()); selectStoryRole(updated.id); setEditingRoleId(null) }}/>

  return <main className="phone story-phone" data-status-bar-color="#ededed">
    <header className="story-header"><button type="button" onClick={onBack} aria-label="返回桌面"><ArrowLeft size={22}/></button><strong>剧情</strong><button type="button" className="story-import-button" aria-label="导入角色" title="导入角色" onClick={() => cardInput.current?.click()}><FileUp size={20}/></button><input ref={cardInput} type="file" accept=".png,.json,image/png,application/json" hidden onChange={(event) => { void importCard(event.target.files?.[0]); event.currentTarget.value = '' }}/></header>
    {roles.length === 0 ? <section className="story-empty"><BookOpen size={44}/><strong>开始你的剧情</strong><span>导入 SillyTavern PNG 或 JSON 角色卡。角色会同时成为微信联系人。</span><button type="button" onClick={() => cardInput.current?.click()}>导入角色卡</button></section> : <>
      <div className="story-character-strip" aria-label="选择角色">{roles.map((item) => <button key={item.id} type="button" title="连续点按三次编辑角色卡" className={item.id === role?.id ? 'active' : ''} onClick={() => handleRoleCardTap(item)}>{item.photo ? <img src={item.photo} alt=""/> : <span>{item.name.slice(0, 1)}</span>}<strong>{item.name}</strong></button>)}</div>
      {role && <><section className="story-character-bar">{role.photo ? <img src={role.photo} alt=""/> : <span className="story-avatar-fallback">{role.name.slice(0, 1)}</span>}<div><strong>{role.name}</strong><small>剧情记录与微信记忆互通</small></div><button type="button" onClick={() => onOpenWechat({ ...role, type: 'direct' })}><MessageCircle size={17}/>微信</button></section>
        <nav className="story-tabs">{(['剧情', '世界书', '预设', '正则'] as StoryTab[]).map((item) => <button key={item} className={tab === item ? 'active' : ''} type="button" onClick={() => { if (item === '预设') { setExpandedPresetId(null); setExpandedPresetGroups(new Set()) } if (item === '世界书') setExpandedWorldbookId(null); setRegexMenu(null); setTab(item) }}>{item}</button>)}</nav>
        {error && <div className="story-error" role="alert">{error}</div>}{successNotice && <div className="story-error story-success-notice" role="status">{successNotice}</div>}
        {tab === '剧情' && <><section ref={storyTranscriptRef} className="story-transcript" aria-label="剧情记录" style={{ visibility: storyDataReady && loadedStoryRoleId === role.id && storyScrollRestoredRoleId === role.id ? 'visible' : 'hidden' }} onScroll={(event) => { if (role) rememberStoryScrollPosition(role.id, event.currentTarget.scrollTop) }} onPointerDown={(event) => { if (!(event.target as HTMLElement).closest('.story-message-actions-menu,.story-message-more')) setMessageMenuId(null) }}>
          {deleteSelectionMode && <div className="story-message-selection-bar"><strong>选择要删除的消息（已选 {selectedMessageIds.size} 条）</strong><button type="button" onClick={() => setSelectedMessageIds(new Set(data.messages.map((message) => message.id)))}>全选</button><button type="button" className="danger" disabled={!selectedMessageIds.size} onClick={deleteSelectedMessages}>删除</button><button type="button" onClick={() => { setDeleteSelectionMode(false); setSelectedMessageIds(new Set()) }}>取消</button></div>}
          {data.messages.length === 0 ? <div className="story-intro"><strong>{storyDataReady ? `与 ${role.name} 开始一段故事` : '正在读取本地剧情…'}</strong><span>{storyDataReady ? '描述场景或发送第一句话，AI 会根据角色设定接续剧情。' : '读取完成后即可继续。'}</span></div> : data.messages.map(renderStoryMessage)}{busy && <div className="story-generating">{role.name} 正在继续剧情…</div>}</section>
          <form className="story-composer" onSubmit={submitStoryComposer} onPointerDown={(event) => { if (!(event.target as HTMLElement).closest('.story-more-actions')) setStoryActionsOpen(false) }}>
            <div className="story-more-actions"><button type="button" className="story-composer-more" aria-label="更多剧情操作" title="更多剧情操作" disabled={busy} onClick={() => setStoryActionsOpen((open) => !open)}><MoreHorizontal size={22}/></button>{storyActionsOpen && <div className="story-more-menu"><button type="button" onClick={beginNewStorySave}>开始新存档</button><button type="button" onClick={() => { setStoryActionsOpen(false); setSaveManagerOpen(true) }}>管理存档（{data.saves?.length ?? 0}）</button><button type="button" disabled={!data.messages.length} onClick={startMessageDeletion}>删除消息</button><button type="button" disabled={!data.messages.length} onClick={regenerateStoryReply}><RotateCcw size={14}/>重新生成</button></div>}</div>
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={storyDataReady ? '描述你的行动，或让剧情继续…' : '正在读取本地剧情…'} rows={2} disabled={busy || !storyDataReady}/><button className={`story-composer-heart${busy ? ' is-waiting' : ''}`} type="submit" aria-label={busy ? '正在等待AI回复' : draft.trim() ? '发送消息' : data.messages.at(-1)?.role === 'user' ? '等待AI回复' : '继续生成'} title={busy ? '正在等待 AI 回复' : draft.trim() ? '发送消息' : data.messages.at(-1)?.role === 'user' ? '等待 AI 回复' : '继续生成'} disabled={!storyDataReady || busy || (!draft.trim() && !data.messages.length)}><Heart size={22} fill="currentColor"/></button>
          </form></>}
        {tab === '世界书' && <section className="story-manage-panel"><header><div><strong>剧情专属世界书</strong><small>与微信世界书分开保存</small></div><button type="button" onClick={() => setWorldbookDraft({ id: uid('story-book'), name: '', content: '' })}><Plus size={17}/>新建</button></header>{data.worldbooks.length ? data.worldbooks.map(renderWorldbook) : <p className="story-manage-empty">尚无剧情世界书。角色卡附带的世界书也会单独保存在这里。</p>}</section>}
        {tab === '预设' && <section className="story-manage-panel story-preset-library"><header><div><strong>SillyTavern 预设库</strong><small>切换预设时会同步应用其提示词、参数和正则规则</small></div><button type="button" disabled={!presetsReady} onClick={() => presetInput.current?.click()}><FileUp size={17}/>导入 JSON</button><input ref={presetInput} type="file" accept=".json,application/json" multiple hidden onChange={(event) => { void importPresets(event.currentTarget.files ?? undefined); event.currentTarget.value = '' }}/></header>{!presetsReady ? <p className="story-manage-empty">正在读取已保存的预设…</p> : <><div className="story-preset-library-toolbar"><select aria-label="选择并应用预设" value={selectedPreset?.id ?? ''} onChange={(event) => activatePreset(event.currentTarget.value)}><option value="">选择预设…</option>{data.presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select><button type="button" disabled={!selectedPreset} onClick={() => { void savePresetLibrary() }}>保存</button><button type="button" disabled={!selectedPreset} onClick={renameSelectedPreset}>重命名</button><button type="button" disabled={!selectedPreset} onClick={saveSelectedPresetAs}>另存为</button><button type="button" className="danger" disabled={!selectedPreset} onClick={deleteSelectedPreset}>删除</button></div>{data.presets.length ? data.presets.map(renderPreset) : <p className="story-manage-empty">预设库为空。可以导入一个或多个 SillyTavern JSON 预设。</p>}</>}</section>}
        {tab === '正则' && <>{renderCharacterRegexManager()}<section className="story-manage-panel story-regex-manager" onPointerDown={(event) => { if (!(event.target as HTMLElement).closest('.story-regex-rule-menu')) setRegexMenu(null) }}><header><div><strong>预设正则规则</strong><small>{!presetsReady ? '正在读取预设…' : selectedPreset ? `当前应用预设：${selectedPreset.name} · ${(selectedPreset.regexRules ?? []).length} 条规则` : '显示当前应用预设实际使用的正则'}</small></div><div className="story-regex-header-actions">{presetsReady && <select aria-label="选择应用预设及其正则" value={selectedPreset?.id ?? ''} onChange={(event) => activatePreset(event.currentTarget.value)}><option value="">选择预设…</option>{data.presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name} · {(preset.regexRules ?? []).length} 条正则</option>)}</select>}{presetsReady && selectedPreset && <button type="button" onClick={() => setRegexDraft({ presetId: selectedPreset.id, rule: { id: uid('preset-regex'), scriptName: '新正则规则', findRegex: '/pattern/g', replaceString: '', enabled: true, placement: [2], promptOnly: true, markdownOnly: false, runOnEdit: false, substituteRegex: 0, trimStrings: [] } })}><Plus size={15}/>添加规则</button>}</div></header>{!presetsReady ? <p className="story-manage-empty">正在读取已保存的正则规则…</p> : !selectedPreset ? <div className="story-regex-manager-empty"><strong>尚未选择预设</strong><span>选择预设后查看其正则规则；角色卡自带的正则仍会独立生效。</span><button type="button" onClick={() => setTab('预设')}>前往预设</button></div> : selectedPreset.regexRules?.length ? <div className="story-regex-manager-list">{selectedPreset.regexRules.map((rule) => renderRegexManagerRow(selectedPreset, rule))}</div> : <div className="story-regex-manager-empty"><strong>当前预设没有正则规则</strong><span>切换其他预设，或添加一条新规则。</span></div>}</section></>}
      </>}
    </>}
    {worldbookDraft && <div className="story-modal-backdrop" onClick={() => setWorldbookDraft(null)}><section className="story-worldbook-modal" onClick={(event) => event.stopPropagation()}><h2>剧情世界书</h2><label>名称<input value={worldbookDraft.name} onChange={(event) => setWorldbookDraft({ ...worldbookDraft, name: event.target.value })}/></label><label>设定内容<textarea rows={9} value={worldbookDraft.content} onChange={(event) => setWorldbookDraft({ ...worldbookDraft, content: event.target.value })}/></label><footer><button type="button" onClick={() => setWorldbookDraft(null)}>取消</button><button type="button" onClick={saveWorldbook}>保存</button></footer></section></div>}
    {worldbookEntryDraft && <div className="story-modal-backdrop" onClick={() => setWorldbookEntryDraft(null)}><section className="story-worldbook-modal story-worldbook-entry-modal" onClick={(event) => event.stopPropagation()}><h2>世界书条目</h2><label>条目名称<input autoFocus value={worldbookEntryDraft.entry.comment} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, comment: event.target.value } })}/></label><label>关键词<input value={worldbookEntryDraft.entry.keys.join('、')} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, keys: event.target.value.split(/[,，、;；\n]/).map((key) => key.trim()).filter(Boolean) } })} placeholder="多个关键词用逗号或顿号分隔"/></label><label>次关键词<input value={worldbookEntryDraft.entry.secondaryKeys.join('、')} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, secondaryKeys: event.target.value.split(/[,，、;；\n]/).map((key) => key.trim()).filter(Boolean) } })} placeholder="选择性触发时使用"/></label><label>条目内容<textarea rows={7} value={worldbookEntryDraft.entry.content} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, content: event.target.value } })}/></label><label>注入位置<select value={worldbookEntryDraft.entry.position ?? 0} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, position: Number(event.target.value) } })}><option value={0}>角色定义之前</option><option value={1}>角色定义之后</option><option value={2}>示例消息之前</option><option value={3}>示例消息之后</option><option value={4}>在聊天记录深度注入</option><option value={5}>作者注记顶部</option><option value={6}>作者注记底部</option></select></label>{(worldbookEntryDraft.entry.position ?? 0) === 4 && <label>注入角色<select value={worldbookEntryDraft.entry.injectionRole ?? 'system'} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, injectionRole: event.target.value as 'system' | 'user' | 'assistant' } })}><option value="system">system</option><option value="user">user</option><option value="assistant">assistant</option></select></label>}<div className="story-worldbook-numeric-fields"><label>深度<input type="number" min="0" value={worldbookEntryDraft.entry.depth ?? 0} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, depth: Math.max(0, Number(event.target.value) || 0) } })}/></label><label>顺序<input type="number" value={worldbookEntryDraft.entry.insertionOrder ?? 100} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, insertionOrder: Number(event.target.value) || 0 } })}/></label><label>触发概率 %<input type="number" min="0" max="100" value={worldbookEntryDraft.entry.probability ?? 100} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, probability: Math.min(100, Math.max(0, Number(event.target.value) || 0)) } })}/></label></div><label className="story-worldbook-check"><input type="checkbox" checked={worldbookEntryDraft.entry.constant} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, constant: event.target.checked } })}/>常驻注入</label><label className="story-worldbook-check"><input type="checkbox" checked={worldbookEntryDraft.entry.selective} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, selective: event.target.checked } })}/>选择性触发（次关键词也需匹配）</label><label className="story-worldbook-check"><input type="checkbox" checked={worldbookEntryDraft.entry.enabled} onChange={(event) => setWorldbookEntryDraft({ ...worldbookEntryDraft, entry: { ...worldbookEntryDraft.entry, enabled: event.target.checked } })}/>启用条目</label><footer><button type="button" onClick={() => setWorldbookEntryDraft(null)}>取消</button><button type="button" onClick={saveWorldbookEntry}>保存条目</button></footer></section></div>}
    {groupDraft && <div className="story-modal-backdrop" onClick={() => setGroupDraft(null)}><section className="story-worldbook-modal" onClick={(event) => event.stopPropagation()}><h2>编辑分组</h2><label>分组名称<input autoFocus value={groupDraft.name} onChange={(event) => setGroupDraft({ ...groupDraft, name: event.target.value })}/></label><footer><button type="button" onClick={() => setGroupDraft(null)}>取消</button><button type="button" onClick={saveGroupName}>保存</button></footer></section></div>}
    {promptDraft && <div className="story-modal-backdrop" onClick={() => setPromptDraft(null)}><section className="story-worldbook-modal story-prompt-edit-modal" onClick={(event) => event.stopPropagation()}><h2>编辑预设条目</h2><label>条目名称<input autoFocus value={promptDraft.prompt.name} onChange={(event) => setPromptDraft({ ...promptDraft, prompt: { ...promptDraft.prompt, name: event.target.value } })}/></label><label>注入角色<select value={promptDraft.prompt.role} onChange={(event) => setPromptDraft({ ...promptDraft, prompt: { ...promptDraft.prompt, role: event.target.value as StoryPresetPrompt['role'] } })}><option value="system">system</option><option value="user">user</option><option value="assistant">assistant</option></select></label><label>条目内容<textarea rows={10} value={promptDraft.prompt.content} onChange={(event) => setPromptDraft({ ...promptDraft, prompt: { ...promptDraft.prompt, content: event.target.value } })} placeholder={promptDraft.prompt.marker ? '这是一个位置标记，没有正文内容。' : ''}/></label><footer><button type="button" onClick={() => setPromptDraft(null)}>取消</button><button type="button" onClick={savePromptDraft}>保存</button></footer></section></div>}
    {regexDraft && <div className="story-modal-backdrop" onClick={() => setRegexDraft(null)}><section className="story-worldbook-modal story-regex-edit-modal" onClick={(event) => event.stopPropagation()}><h2>编辑正则规则</h2><label>规则名称<input autoFocus value={regexDraft.rule.scriptName} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, scriptName: event.target.value } })}/></label><label>查找正则式<textarea rows={4} value={regexDraft.rule.findRegex} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, findRegex: event.target.value } })} placeholder="例如 /\[隐藏内容\][\\s\\S]*?\\[\\/隐藏内容\\]/g"/></label>{presetRegexError(regexDraft.rule.findRegex) && <p className="story-regex-validation-error">正则格式错误：{presetRegexError(regexDraft.rule.findRegex)}。规则仍可保存，但生成时会跳过该规则。</p>}<label>替换内容<textarea rows={3} value={regexDraft.rule.replaceString} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, replaceString: event.target.value } })} placeholder="支持 $1、$2 等捕获组引用"/></label><fieldset className="story-regex-scope"><legend>作用范围</legend>{[{ value: 1, label: '用户输入' }, { value: 2, label: 'AI 回复上下文' }, ...regexDraft.rule.placement.filter((value) => value !== 1 && value !== 2).map((value) => ({ value, label: `兼容范围 ${value}` }))].map(({ value, label }) => <label key={value}><input type="checkbox" checked={regexDraft.rule.placement.includes(value)} onChange={(event) => { const placement = event.target.checked ? [...new Set([...regexDraft.rule.placement, value])] : regexDraft.rule.placement.filter((item) => item !== value); setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, placement } }) }}/>{label}</label>)}</fieldset><div className="story-worldbook-numeric-fields"><label>最小深度<input type="number" min="0" value={regexDraft.rule.minDepth ?? ''} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, minDepth: event.target.value === '' ? null : Math.max(0, Number(event.target.value) || 0) } })}/></label><label>最大深度<input type="number" min="0" value={regexDraft.rule.maxDepth ?? ''} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, maxDepth: event.target.value === '' ? null : Math.max(0, Number(event.target.value) || 0) } })}/></label></div><label className="story-worldbook-check"><input type="checkbox" checked={regexDraft.rule.enabled} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, enabled: event.target.checked } })}/>启用此规则</label><label className="story-worldbook-check"><input type="checkbox" checked={regexDraft.rule.promptOnly} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, promptOnly: event.target.checked } })}/>仅处理发送给 AI 的提示词</label><label className="story-worldbook-check"><input type="checkbox" checked={regexDraft.rule.markdownOnly} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, markdownOnly: event.target.checked } })}/>仅在 Markdown 渲染时处理（保留设置）</label><label>修剪文本（每行一项）<textarea rows={2} value={regexDraft.rule.trimStrings.join('\n')} onChange={(event) => setRegexDraft({ ...regexDraft, rule: { ...regexDraft.rule, trimStrings: event.target.value.split('\n') } })}/></label><footer><button type="button" onClick={() => setRegexDraft(null)}>取消</button><button type="button" onClick={saveRegexDraft}>保存规则</button></footer></section></div>}
    {messageDraft && <div className="story-modal-backdrop" onClick={() => setMessageDraft(null)}><section className="story-worldbook-modal story-message-edit-modal" onClick={(event) => event.stopPropagation()}><h2>编辑剧情消息</h2><label>消息内容<textarea autoFocus rows={10} value={messageDraft.content} onChange={(event) => setMessageDraft({ ...messageDraft, content: event.target.value })}/></label><footer><button type="button" onClick={() => setMessageDraft(null)}>取消</button><button type="button" onClick={saveStoryMessage}>保存</button></footer></section></div>}
    {saveManagerOpen && <div className="story-modal-backdrop" onClick={() => setSaveManagerOpen(false)}><section className="story-worldbook-modal story-save-manager" onClick={(event) => event.stopPropagation()}><header><h2>管理存档</h2><button type="button" aria-label="关闭存档管理" onClick={() => setSaveManagerOpen(false)}><X size={19}/></button></header>{data.saves?.length ? <div className="story-save-list">{data.saves.map((save) => <article key={save.id}><div><strong>{save.name}</strong><small>{new Date(save.createdAt).toLocaleString('zh-CN')} · {save.messages.length} 条消息</small></div><button type="button" onClick={() => loadStorySave(save)}>载入</button><button type="button" aria-label={`重命名${save.name}`} onClick={() => renameStorySave(save)}><Pencil size={15}/></button><button type="button" className="danger" aria-label={`删除${save.name}`} onClick={() => deleteStorySave(save)}><Trash2 size={15}/></button></article>)}</div> : <p className="story-save-empty">还没有存档。点击左侧“更多”可以把当前剧情保存并开始新存档。</p>}<footer><button type="button" onClick={() => setSaveManagerOpen(false)}>完成</button></footer></section></div>}
  </main>
}
