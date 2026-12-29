import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, ImagePlus, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react'
import './MomentsPage.css'
import './MomentsPublish.css'
import './MomentsActions.css'
import likeIcon from './assets/moments-like.png'
import redLikeIcon from './assets/moments-red like.png'
import blueLikeIcon from './assets/moments-blue like.png'
import commentIcon from './assets/moments-comment.png'
import defaultAvatar from './assets/Default avatar.png'
import returnIcon from './assets/lts-return.png'

type MomentsPageProps = { onBack: () => void }
type MomentComment = { name: string; text: string }
type MomentPost = { id: string; name: string; avatar: string; style: string; text: string; time: string; createdAt?: number; image?: string; imageText?: string; imageUrl?: string; imageUrls?: string[]; visibility?: 'public' | 'private'; liked?: boolean; comments?: MomentComment[] }
function getSavedPosts(): MomentPost[] { try { return JSON.parse(localStorage.getItem('moments-user-posts') ?? '[]') as MomentPost[] } catch { return [] } }
function getInteractions(): Record<string, Pick<MomentPost, 'liked' | 'comments'>> { try { return JSON.parse(localStorage.getItem('moments-interactions') ?? '{}') as Record<string, Pick<MomentPost, 'liked' | 'comments'>> } catch { return {} } }
function getSavedCoverImage(): string | null { try { return localStorage.getItem('moments-cover-image') } catch { return null } }
const createMomentId = () => globalThis.crypto?.randomUUID?.() ?? `moment-${Date.now()}-${Math.random().toString(36).slice(2)}`
function toLocalDateTimeValue(timestamp: number): string {
  const date = new Date(timestamp)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(timestamp - offset).toISOString().slice(0, 16)
}
function makeMomentTimeLabel(timestamp: number): string {
  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const day = (value: Date) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`
  const prefix = day(date) === day(today) ? '今天' : day(date) === day(yesterday) ? '昨天' : `${date.getMonth() + 1}月${date.getDate()}日`
  const time = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  return `${prefix} ${time}`
}
function parseLegacyMomentTime(label: string): number | undefined {
  const match = label.match(/^(今天|昨天)\s+(\d{1,2}):(\d{2})$/)
  if (!match) return undefined
  const date = new Date()
  if (match[1] === '昨天') date.setDate(date.getDate() - 1)
  date.setHours(Number(match[2]), Number(match[3]), 0, 0)
  if (date.getTime() > Date.now()) date.setDate(date.getDate() - 1)
  return date.getTime()
}
function formatMomentTime(createdAt: number | undefined, fallback: string, now: number): string {
  const timestamp = createdAt ?? parseLegacyMomentTime(fallback)
  if (timestamp === undefined) return fallback
  const elapsed = Math.max(0, now - timestamp)
  const postDate = new Date(timestamp)
  const currentDate = new Date(now)
  const localDayNumber = (date: Date) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
  const days = Math.max(0, localDayNumber(currentDate) - localDayNumber(postDate))
  if (days === 1) return '昨天'
  if (days > 1) return `${days}天前`
  if (elapsed < 60_000) return '刚刚'
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 60) return `${minutes}分钟前`
  return `${Math.floor(elapsed / 3_600_000)}小时前`
}
function getCurrentUserInfo() {
  return {
    nickname: localStorage.getItem('mira-profile-nickname') || 'User',
    avatar: localStorage.getItem('mira-user-avatar') || defaultAvatar,
  }
}

/** A lightweight social feed and composer shell for the Moments entry. */
export default function MomentsPage({ onBack }: MomentsPageProps) {
  const [userInfo, setUserInfo] = useState(getCurrentUserInfo)
  const [headerFade, setHeaderFade] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [coverImage, setCoverImage] = useState<string | null>(getSavedCoverImage)
  const [composerOpen, setComposerOpen] = useState(false)
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [visibilityPickerOpen, setVisibilityPickerOpen] = useState(false)
  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [draftCreatedAt, setDraftCreatedAt] = useState('')
  const [posts, setPosts] = useState<MomentPost[]>(() => {
    const interactions = getInteractions()
    return getSavedPosts().map((post) => ({ ...post, createdAt: post.createdAt ?? parseLegacyMomentTime(post.time), ...interactions[post.id] }))
  })
  const [imagePreviews, setImagePreviews] = useState<string[]>([])
  const [activeMenu, setActiveMenu] = useState<string | null>(null)
  const [expandedImage, setExpandedImage] = useState<string | null>(null)
  const [commentingPost, setCommentingPost] = useState<string | null>(null)
  const [commentDraft, setCommentDraft] = useState('')
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const coverImageInput = useRef<HTMLInputElement>(null)
  const coverRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!expandedImage) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpandedImage(null) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [expandedImage])
  useEffect(() => {
    const handleAndroidBack = (event: Event) => {
      if (!composerOpen) return
      event.preventDefault()
      discardDraft()
    }
    window.addEventListener('miru-moments-back', handleAndroidBack)
    return () => window.removeEventListener('miru-moments-back', handleAndroidBack)
  }, [composerOpen])
  useEffect(() => {
    const cover = coverRef.current
    const sizingContainer = cover?.parentElement
    if (!cover || !sizingContainer) return
    const updateCoverSize = () => { cover.style.height = sizingContainer.clientWidth + 'px' }
    updateCoverSize()
    const observer = new ResizeObserver(updateCoverSize)
    observer.observe(sizingContainer)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const syncUserInfo = () => setUserInfo(getCurrentUserInfo())
    window.addEventListener('mira-profile-changed', syncUserInfo)
    window.addEventListener('mira-user-avatar-changed', syncUserInfo)
    window.addEventListener('storage', syncUserInfo)
    return () => {
      window.removeEventListener('mira-profile-changed', syncUserInfo)
      window.removeEventListener('mira-user-avatar-changed', syncUserInfo)
      window.removeEventListener('storage', syncUserInfo)
    }
  }, [])
  const savePosts = (next: MomentPost[]) => {
    setPosts(next)
    try {
      localStorage.setItem('moments-user-posts', JSON.stringify(next.filter((post) => post.style === 'own')))
      localStorage.setItem('moments-interactions', JSON.stringify(Object.fromEntries(next.map(({ id, liked, comments }) => [id, { liked: Boolean(liked), comments: comments ?? [] }]))))
    } catch { /* Preserve the current view when browser storage is full. */ }
  }
  const discardDraft = () => { setDraft(''); setImagePreviews([]); setDraftCreatedAt(''); setEditingPostId(null); setVisibility('public'); setVisibilityPickerOpen(false); setComposerOpen(false) }
  const editPost = (post: MomentPost) => {
    const createdAt = post.createdAt ?? parseLegacyMomentTime(post.time) ?? Date.now()
    setEditingPostId(post.id)
    setDraft(post.text)
    setImagePreviews(post.imageUrls ?? (post.imageUrl ? [post.imageUrl] : []))
    setDraftCreatedAt(toLocalDateTimeValue(createdAt))
    setVisibility(post.visibility ?? 'public')
    setVisibilityPickerOpen(false)
    setComposerOpen(true)
    setActiveMenu(null)
  }
  const publishPost = () => {
    const text = draft.trim()
    if (!text && !imagePreviews.length) return
    const createdAt = draftCreatedAt ? new Date(draftCreatedAt).getTime() : Date.now()
    if (!Number.isFinite(createdAt)) return
    if (editingPostId) {
      savePosts(posts.map((post) => post.id === editingPostId ? { ...post, text, createdAt, time: makeMomentTimeLabel(createdAt), imageUrl: imagePreviews[0], imageUrls: imagePreviews.length ? imagePreviews : undefined, visibility } : post))
    } else {
      savePosts([{ id: createMomentId(), name: '我', avatar: '我', style: 'own', text, time: makeMomentTimeLabel(createdAt), createdAt, imageUrl: imagePreviews[0], imageUrls: imagePreviews.length ? imagePreviews : undefined, visibility }, ...posts])
    }
    discardDraft()
  }
  const selectImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    if (!files.length) return
    const availableSlots = 9 - imagePreviews.length
    if (files.length > availableSlots) window.alert('朋友圈最多添加9张图片')
    files.slice(0, availableSlots).forEach((file) => {
      if (!file.type.startsWith('image/')) return
      const reader = new FileReader()
      reader.onload = () => { if (typeof reader.result === 'string') setImagePreviews((current) => current.length < 9 ? [...current, reader.result as string] : current) }
      reader.readAsDataURL(file)
    })
    event.target.value = ''
  }
  const selectCoverImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      setCoverImage(reader.result)
      try { localStorage.setItem('moments-cover-image', reader.result) } catch { /* Keep the selected image for this session if storage is full. */ }
    }
    reader.readAsDataURL(file)
    event.target.value = ''
  }
  const toggleLike = (post: MomentPost) => savePosts(posts.map((item) => item.id === post.id ? { ...item, liked: !item.liked } : item))
  const submitComment = (post: MomentPost) => {
    const text = commentDraft.trim()
    if (!text) return
    savePosts(posts.map((item) => item.id === post.id ? { ...item, comments: [...(item.comments ?? []), { name: '我', text }] } : item))
    setCommentDraft(''); setCommentingPost(null)
  }
  const deletePost = () => {
    if (!pendingDelete) return
    savePosts(posts.filter((item) => item.id !== pendingDelete.id))
    setPendingDelete(null)
  }

  return <main className="app-shell"><div className={'phone moments-phone' + (composerOpen ? ' is-publishing' : '')} data-status-bar-color={composerOpen ? '#ffffff' : '#000000'} data-status-bar-transparent="true">
    {!composerOpen && <>
    <header className="moments-header"><button className="moments-back-button" onClick={onBack} aria-label="返回发现"><img src={returnIcon} alt=""/></button><strong style={{ opacity: headerFade }}>朋友圈</strong><button onClick={() => setComposerOpen(true)} aria-label="发布朋友圈"><MoreHorizontal size={32}/></button></header>
    <section className="moments-feed" onScroll={(event) => setHeaderFade(Math.min(event.currentTarget.scrollTop / 120, 1))}>
      <div className="moments-cover" ref={coverRef} role="button" tabIndex={0} aria-label="点击更换朋友圈背景图" onClick={() => coverImageInput.current?.click()} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); coverImageInput.current?.click() } }}><div className="cover-art" style={coverImage ? { backgroundImage: 'url(' + coverImage + ')', backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}><span>☁</span><i/></div><div className="cover-profile"><span className="moments-avatar mira"><img src={userInfo.avatar} alt=""/></span><strong>{userInfo.nickname}</strong></div></div>
      <input ref={coverImageInput} className="local-image-input" type="file" accept="image/*" onChange={selectCoverImage} hidden/>
      {posts.map((post) => { const isOwnPost = post.style === 'own'; const postImages = post.imageUrls ?? (post.imageUrl ? [post.imageUrl] : []); return <article className="moment-post" key={post.id}><span className={'moments-avatar ' + post.style}>{isOwnPost ? <img src={userInfo.avatar} alt=""/> : post.avatar}</span><div className="moment-post-body"><strong className="moment-name">{isOwnPost ? userInfo.nickname : post.name}</strong>{post.text && <p>{post.text}</p>}{postImages.length > 0 ? <div className={'moment-photo-grid' + (postImages.length === 1 ? ' single-photo' : '')}>{postImages.map((src, index) => <button className="moment-photo-preview-trigger" key={`${post.id}-photo-${index}`} onClick={() => setExpandedImage(src)} aria-label={`查看第${index + 1}张朋友圈图片大图`}><img src={src} alt={`朋友圈图片 ${index + 1}`}/></button>)}</div> : post.image && <div className={'moment-photo ' + post.image}><span>{post.image === 'evening' ? '🌆' : '🍵'}</span><small>{post.imageText}</small></div>}<div className="moment-meta"><time>{formatMomentTime(post.createdAt, post.time, now)}</time><div className="moment-actions"><button aria-label="动态操作" onClick={() => setActiveMenu(activeMenu === post.id ? null : post.id)}><MoreHorizontal size={17}/></button>{activeMenu === post.id && <div className={'moment-action-menu' + (isOwnPost ? ' has-edit-action' : '')}>{isOwnPost && <button onClick={() => editPost(post)}><Pencil size={14}/>编辑</button>}<button onClick={() => { toggleLike(post); setActiveMenu(null) }}><img className="moment-menu-icon" src={post.liked ? redLikeIcon : likeIcon} alt="" aria-hidden="true"/>{post.liked ? '取消' : '赞'}</button><button onClick={() => { setCommentingPost(post.id); setCommentDraft(''); setActiveMenu(null) }}><img className="moment-menu-icon" src={commentIcon} alt="" aria-hidden="true"/>评论</button><button className="delete-action" onClick={() => { setActiveMenu(null); setPendingDelete(post) }}><Trash2 size={14}/>删除</button></div>}</div></div>
        {(post.liked || post.comments?.length) ? <div className="moment-social">{post.liked && <div className="moment-likes"><img className="moment-menu-icon" src={blueLikeIcon} alt="" aria-hidden="true"/><span>我</span></div>}{post.comments?.map((comment, index) => <div className="moment-comment" key={`${post.id}-comment-${index}`}><strong>{comment.name}：</strong>{comment.text}</div>)}</div> : null}
        {commentingPost === post.id && <form className="moment-comment-form" onSubmit={(event) => { event.preventDefault(); submitComment(post) }}><input autoFocus value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} placeholder="评论…"/><button type="submit" disabled={!commentDraft.trim()}>发送</button></form>}
      </div></article>})}
    </section>
    {pendingDelete && <div className="delete-confirm-scrim" onClick={() => setPendingDelete(null)}><section className="delete-confirm-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><p>确定要删除这条朋友圈吗？删除后不可恢复</p><div><button onClick={() => setPendingDelete(null)}>取消</button><button className="confirm-delete-button" onClick={deletePost}>确认删除</button></div></section></div>}
    {expandedImage && <div className="moment-image-lightbox" role="dialog" aria-modal="true" aria-label="图片预览" onClick={() => setExpandedImage(null)}><button className="moment-image-lightbox-close" onClick={() => setExpandedImage(null)} aria-label="关闭图片预览"><X size={25}/></button><img src={expandedImage} alt="朋友圈大图" onClick={(event) => event.stopPropagation()}/></div>}
    </>}
    {composerOpen && <section className="moment-publish-page" aria-label="发布朋友圈">
      <header className="moments-publish-header"><button type="button" onClick={discardDraft}>取消</button><button className="publish-button" type="button" onClick={publishPost} disabled={!draft.trim() && !imagePreviews.length}>{editingPostId ? '保存' : '发表'}</button></header>
      <div className="moment-publish-content">
        <textarea autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="这一刻的想法…" aria-label="朋友圈内容"/>
        <input ref={fileInput} className="local-image-input" type="file" accept="image/*" multiple onChange={selectImage}/>
        <div className="composer-photos">{imagePreviews.map((src, index) => <div className="composer-photo-preview" key={`draft-photo-${index}`}><img src={src} alt={`图片预览 ${index + 1}`}/><button type="button" onClick={() => setImagePreviews((current) => current.filter((_, photoIndex) => photoIndex !== index))} aria-label={`移除第${index + 1}张图片`}><X size={13}/></button></div>)}{imagePreviews.length < 9 && <button type="button" className="add-photo" onClick={() => fileInput.current?.click()} aria-label="添加图片"><ImagePlus size={23}/><span>添加图片</span></button>}</div>
        {editingPostId && <label className="moment-edit-time">发布时间<input type="datetime-local" value={draftCreatedAt} onChange={(event) => setDraftCreatedAt(event.target.value)}/></label>}
        <div className="composer-options">
          <div className="publish-option"><span>所在位置</span><span className="publish-option-value">添加位置 <ChevronRight size={17}/></span></div>
          <div className="publish-option"><span>提醒谁看</span><span className="publish-option-value"><ChevronRight size={17}/></span></div>
          <button type="button" className="publish-option" onClick={() => setVisibilityPickerOpen((open) => !open)}><span>谁可以看</span><span className="publish-option-value">{visibility === 'public' ? '公开' : '私密'}<ChevronRight size={17}/></span></button>
        </div>
        {visibilityPickerOpen && <div className="visibility-picker" role="group" aria-label="选择谁可以看">
          <button type="button" onClick={() => { setVisibility('public'); setVisibilityPickerOpen(false) }}><span><strong>公开</strong><small>所有人可见</small></span>{visibility === 'public' && <Check size={18}/>}</button>
          <button type="button" onClick={() => { setVisibility('private'); setVisibilityPickerOpen(false) }}><span><strong>私密</strong><small>仅自己可见</small></span>{visibility === 'private' && <Check size={18}/>}</button>
        </div>}
      </div>
    </section>}
  </div></main>
}







