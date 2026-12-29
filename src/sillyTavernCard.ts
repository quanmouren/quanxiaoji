import type { StoryPresetRegexRule } from './storyStore'

export type ImportedCharacterWorldbook = {
  id: string; title: string; section: 'offline'; category: string; createdAt: number
  entries: Array<{ id: string; comment: string; keys: string[]; secondaryKeys: string[]; content: string; enabled: boolean; constant: boolean; selective: boolean; insertionOrder: number; position: number; depth: number; metadata: Record<string, unknown> }>
}
export type ImportedCharacterCard = { name: string; persona: string; greeting?: string; greetings?: string[]; regexRules?: StoryPresetRegexRule[]; photo?: string; worldbook?: ImportedCharacterWorldbook }

const decodeUtf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const parseJsonPayload = (payload: string) => {
  const text = payload.trim()
  try { return JSON.parse(text) as Record<string, unknown> } catch { /* Try the base64 encoded PNG card payload. */ }
  try {
    const binary = atob(text.replace(/\s/g, ''))
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    return JSON.parse(decodeUtf8(bytes)) as Record<string, unknown>
  } catch { throw new Error('角色卡内容不是有效的 SillyTavern JSON 或 PNG 角色卡') }
}

async function inflate(bytes: Uint8Array) {
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持读取压缩的 PNG 角色卡')
  const stream = new Blob([Uint8Array.from(bytes).buffer]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function readPngCard(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  if (bytes.length < 8 || signature.some((value, index) => bytes[index] !== value)) throw new Error('这不是有效的 PNG 图片')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false)
    const type = decodeUtf8(bytes.subarray(offset + 4, offset + 8))
    const start = offset + 8
    const end = start + length
    if (end + 4 > bytes.length) break
    const chunk = bytes.subarray(start, end)
    let keyword = ''
    let payload = new Uint8Array()
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const separator = chunk.indexOf(0)
      if (separator >= 0) {
        keyword = decodeUtf8(chunk.subarray(0, separator))
        if (type === 'tEXt') payload = chunk.subarray(separator + 1)
        if (type === 'zTXt' && chunk.length > separator + 2) payload = await inflate(chunk.subarray(separator + 2))
        if (type === 'iTXt') {
          let cursor = separator + 1
          const compressed = chunk[cursor++] === 1
          cursor++ // compression method
          for (let field = 0; field < 2; field++) {
            const endField = chunk.indexOf(0, cursor)
            if (endField < 0) { cursor = chunk.length; break }
            cursor = endField + 1
          }
          payload = chunk.subarray(cursor)
          if (compressed) payload = await inflate(payload)
        }
      }
    }
    if ((keyword === 'chara' || keyword === 'ccv3') && payload.length) return parseJsonPayload(decodeUtf8(payload))
    if (type === 'IEND') break
    offset = end + 4
  }
  throw new Error('PNG 图片中没有找到 SillyTavern 的 chara 角色卡数据')
}

function stringifyField(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map((item) => typeof item === 'string' ? item.trim() : '').filter(Boolean).join('\n')
  return ''
}

function normalizeCard(root: Record<string, unknown>) {
  const nested = root.data && typeof root.data === 'object' ? root.data as Record<string, unknown> : null
  const legacy = root.character && typeof root.character === 'object' ? root.character as Record<string, unknown> : null
  // Some exporters wrap a legacy card in `character`, while newer cards use
  // `data`. Merge instead of choosing one object so wrapper-level fields remain
  // available when the nested object is partial or only contains metadata.
  return { ...root, ...(legacy ?? {}), ...(nested ?? {}) }
}

function firstCardText(data: Record<string, unknown>, root: Record<string, unknown>, ...keys: string[]) {
  for (const source of [data, root]) {
    for (const key of keys) {
      const value = stringifyField(source[key])
      if (value) return value
    }
  }
  return ''
}

function normalizeCharacterBook(value: unknown, characterName: string): ImportedCharacterWorldbook | undefined {
  if (!value || typeof value !== 'object') return undefined
  const book = value as Record<string, unknown>
  const sourceEntries = Array.isArray(book.entries) ? book.entries : book.entries && typeof book.entries === 'object' ? Object.entries(book.entries as Record<string, unknown>).map(([uid, entry]) => entry && typeof entry === 'object' ? { uid, ...(entry as Record<string, unknown>) } : { uid, content: String(entry ?? '') }) : []
  const entries = sourceEntries.flatMap((entry, index) => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as Record<string, unknown>
    const content = stringifyField(item.content)
    if (!content) return []
    const extensions = item.extensions && typeof item.extensions === 'object' ? item.extensions as Record<string, unknown> : {}
    const keywords = item.keys ?? item.key
    const keys = Array.isArray(keywords) ? keywords.map(String).map((key) => key.trim()).filter(Boolean) : typeof keywords === 'string' ? keywords.split(/[,，\n;]/).map((key) => key.trim()).filter(Boolean) : []
    const secondary = item.keysecondary ?? item.secondaryKeys ?? item.secondary_keys
    const secondaryKeys = Array.isArray(secondary) ? secondary.map(String).map((key) => key.trim()).filter(Boolean) : typeof secondary === 'string' ? secondary.split(/[,，\n;]/).map((key) => key.trim()).filter(Boolean) : []
    const metadata = { ...extensions }
    for (const [key, extra] of Object.entries(item)) if (!['uid', 'id', 'comment', 'name', 'key', 'keys', 'keysecondary', 'secondaryKeys', 'secondary_keys', 'content', 'enabled', 'disable', 'constant', 'selective', 'order', 'insertion_order', 'insertionOrder', 'position', 'depth', 'extensions'].includes(key)) metadata[key] = extra
    const positionValue = item.position ?? extensions.position
    const positionNames: Record<string, number> = { before_char: 0, after_char: 1, before_example: 2, after_example: 3, at_depth: 4, before_author_note: 5, after_author_note: 6 }
    const position = typeof positionValue === 'string' ? (positionNames[positionValue] ?? (Number(positionValue) || 0)) : Number(positionValue) || 0
    return [{ id: String(item.uid ?? item.id ?? `entry_${index}_${Math.random().toString(36).slice(2, 6)}`), comment: stringifyField(item.comment) || stringifyField(item.name) || '无标题条目', keys, secondaryKeys, content, enabled: typeof item.enabled === 'boolean' ? item.enabled : item.disable !== true, constant: Boolean(item.constant), selective: Boolean(item.selective), insertionOrder: Number(item.insertion_order ?? item.insertionOrder ?? item.order) || 0, position, depth: Math.max(0, Number(item.depth ?? extensions.depth) || 0), metadata }]
  })
  if (!entries.length) return undefined
  const suffix = stringifyField(book.name) || '世界书'
  return { id: `rolecard-book-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`, title: `${characterName} - ${suffix}`, section: 'offline', category: '角色卡导入', createdAt: Date.now(), entries }
}

function normalizeCharacterRegexRules(root: Record<string, unknown>, data: Record<string, unknown>): StoryPresetRegexRule[] {
  const rootExtensions = root.extensions && typeof root.extensions === 'object' ? root.extensions as Record<string, unknown> : {}
  const dataExtensions = data.extensions && typeof data.extensions === 'object' ? data.extensions as Record<string, unknown> : {}
  const candidates = [dataExtensions.regex_scripts, data.regex_scripts, rootExtensions.regex_scripts, root.regex_scripts]
  const source = (candidates.find((candidate) => Array.isArray(candidate) && candidate.length) ?? candidates.find(Array.isArray)) as unknown[] | undefined
  const known = new Set(['id', 'scriptName', 'findRegex', 'replaceString', 'disabled', 'enabled', 'placement', 'promptOnly', 'markdownOnly', 'minDepth', 'maxDepth', 'runOnEdit', 'substituteRegex', 'trimStrings'])
  return (source ?? []).flatMap((value, index) => {
    if (!value || typeof value !== 'object') return []
    const raw = value as Record<string, unknown>
    const placement = Array.isArray(raw.placement) ? raw.placement.map(Number).filter(Number.isFinite) : raw.placement == null ? [2] : [Number(raw.placement)].filter(Number.isFinite)
    const extras = Object.fromEntries(Object.entries(raw).filter(([key]) => !known.has(key)))
    return [{
      id: String(raw.id ?? `character-regex-${index + 1}-${Math.random().toString(36).slice(2, 7)}`),
      scriptName: String(raw.scriptName ?? `角色卡正则 ${index + 1}`),
      findRegex: String(raw.findRegex ?? ''),
      replaceString: String(raw.replaceString ?? ''),
      enabled: raw.disabled !== true && raw.enabled !== false,
      placement: placement.length ? placement : [2],
      promptOnly: raw.promptOnly !== false,
      markdownOnly: raw.markdownOnly === true,
      minDepth: raw.minDepth == null ? null : Math.max(0, Number(raw.minDepth) || 0),
      maxDepth: raw.maxDepth == null ? null : Math.max(0, Number(raw.maxDepth) || 0),
      runOnEdit: raw.runOnEdit === true,
      substituteRegex: Number(raw.substituteRegex) || 0,
      trimStrings: Array.isArray(raw.trimStrings) ? raw.trimStrings.map(String) : [],
      ...(Object.keys(extras).length ? { extra: extras } : {}),
    }]
  })
}

async function makeAvatar(file: File) {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('角色卡图片无法读取')); image.src = objectUrl })
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('角色头像读取失败，请重试')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally { URL.revokeObjectURL(objectUrl) }
}

export async function importSillyTavernCard(file: File): Promise<ImportedCharacterCard> {
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name)
  const root = isPng ? await readPngCard(file) : parseJsonPayload(await file.text())
  const data = normalizeCard(root)
  const fields: Array<[string, string]> = [
    ['角色描述', firstCardText(data, root, 'description', 'char_description')],
    ['人设', firstCardText(data, root, 'persona', 'char_persona')],
    ['性格', firstCardText(data, root, 'personality', 'char_personality')],
    ['场景', firstCardText(data, root, 'scenario', 'world_scenario')],
    ['对话示例', firstCardText(data, root, 'mes_example', 'example_dialogue')],
    ['系统指令', firstCardText(data, root, 'system_prompt')],
    ['对话后指令', firstCardText(data, root, 'post_history_instructions')],
    ['作者备注', firstCardText(data, root, 'creator_notes', 'creatorcomment')],
  ]
  const sections = fields.flatMap(([label, value]) => {
    return value ? [`【${label}】\n${value}`] : []
  })
  const name = firstCardText(data, root, 'name', 'char_name') || file.name.replace(/\.(png|json)$/i, '').trim()
  const persona = sections.join('\n\n')
  if (!name || !persona) throw new Error('角色卡缺少姓名或可导入的人设内容')
  const firstGreeting = firstCardText(data, root, 'first_mes', 'char_greeting')
  const alternateGreetings = data.alternate_greetings ?? root.alternate_greetings
  const greetings = [firstGreeting, ...(Array.isArray(alternateGreetings) ? alternateGreetings.map(stringifyField) : [stringifyField(alternateGreetings)])].filter((item, index, all) => item && all.indexOf(item) === index)
  const greeting = greetings[0]
  const regexRules = normalizeCharacterRegexRules(root, data)
  const book = normalizeCharacterBook(data.character_book ?? root.character_book, name)
  return { name, persona, ...(greeting ? { greeting } : {}), ...(greetings.length ? { greetings } : {}), ...(regexRules.length ? { regexRules } : {}), ...(isPng ? { photo: await makeAvatar(file) } : {}), ...(book ? { worldbook: book } : {}) }
}

export async function saveImportedCharacterWorldbooks(books: ImportedCharacterWorldbook[]) {
  const { loadWorldbooks, saveWorldbooks } = await import('./worldbookStorage')
  let stored: unknown
  try { stored = await loadWorldbooks() } catch { throw new Error('世界书数据无法读取，请先打开世界书应用检查') }
  if (stored !== null && !Array.isArray(stored)) throw new Error('世界书数据格式异常，未能保存角色卡世界书')
  const existing = (stored ?? []) as unknown[]
  const existingIds = new Set(existing.flatMap((item) => item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string' ? [(item as { id: string }).id] : []))
  const missing = books.filter((book) => !existingIds.has(book.id))
  if (missing.length) {
    await saveWorldbooks([...existing, ...missing] as ImportedCharacterWorldbook[])
    try { localStorage.removeItem('wechat-reading-worldbooks') } catch { /* IndexedDB holds the durable copy. */ }
    window.dispatchEvent(new Event('wechat-reading-worldbooks-changed'))
  }
  return books.map((book) => book.id)
}

export async function saveImportedCharacterWorldbook(book: ImportedCharacterWorldbook) {
  return (await saveImportedCharacterWorldbooks([book]))[0]
}
