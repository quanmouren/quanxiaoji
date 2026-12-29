import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installAccountStorage } from './accountStore'

const root = createRoot(document.getElementById('root')!)
void installAccountStorage().then(() => import('./PhoneRouter.tsx')).then(({ default: PhoneRouter }) => {
  root.render(<StrictMode><PhoneRouter /></StrictMode>)
}).catch((error: unknown) => {
  console.error('App startup failed', error)
  root.render(<main style={{ padding: 24, color: '#333', fontFamily: 'system-ui, sans-serif' }}><h2>应用启动失败</h2><p>本地数据初始化没有完成。请关闭后重新打开；如果问题持续，请提供此错误信息。</p><pre style={{ whiteSpace: 'pre-wrap', color: '#a33' }}>{error instanceof Error ? error.message : String(error)}</pre></main>)
})

const savedFont = localStorage.getItem('mira-app-font')
if (savedFont) document.documentElement.style.setProperty('--app-font-family', savedFont === 'system' ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' : `"${savedFont}"`)
