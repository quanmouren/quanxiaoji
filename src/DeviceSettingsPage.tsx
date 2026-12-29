import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Download, FolderOpen, RotateCcw, Smartphone, Upload } from 'lucide-react'
import { createDeviceBackup, parseDeviceBackupContents, resetDeviceData, restoreDeviceBackup } from './deviceBackup'
import { saveNativeBackup } from './nativeBackup'
import { chooseStoryDataLocation, getStoryDataLocation, type StoryDataLocation } from './storyStore'

type DeviceSettingsPageProps = { onBack: () => void }

function getDeviceName() {
  const userAgent = navigator.userAgent
  const androidModel = userAgent.match(/Android\s+[\d.]+;\s*([^;)]+)/i)?.[1]?.replace(/\s+Build\/.*/i, '').trim()
  if (androidModel && androidModel !== 'K') return androidModel
  if (/iPhone/i.test(userAgent)) return 'iPhone'
  if (/iPad/i.test(userAgent)) return 'iPad'
  return /Android/i.test(userAgent) ? 'Android 设备' : '当前设备'
}

function downloadBackup(contents: string) {
  const backupFile = new File([contents], `miru-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })
  if (navigator.canShare?.({ files: [backupFile] }) && navigator.share) {
    return navigator.share({ files: [backupFile], title: 'MIRU 数据备份' })
  }
  const url = URL.createObjectURL(backupFile)
  const link = document.createElement('a')
  link.href = url
  link.download = backupFile.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return Promise.resolve()
}

export default function DeviceSettingsPage({ onBack }: DeviceSettingsPageProps) {
  const [appVersion, setAppVersion] = useState('1.0')
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [storyDataLocation, setStoryDataLocation] = useState<StoryDataLocation | null>(null)
  const restoreInput = useRef<HTMLInputElement>(null)
  const deviceName = useRef(getDeviceName()).current

  useEffect(() => {
    let active = true
    void App.getInfo().then((info) => {
      if (active && info.version) setAppVersion(info.version)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    void getStoryDataLocation().then((location) => { if (active) setStoryDataLocation(location) }).catch(() => {})
    return () => { active = false }
  }, [])

  const setStorySaveLocation = async () => {
    if (!window.confirm('选择本地文件夹后，现有剧情消息和世界书会迁移到该文件夹；原有数据在迁移成功前不会删除。继续选择吗？')) return
    setWorking(true)
    setNotice('正在迁移剧情数据…')
    try {
      const location = await chooseStoryDataLocation()
      if (!location) { setNotice('已取消选择。'); return }
      setStoryDataLocation(location)
      setNotice(`剧情数据已保存到“${location.name}”。`)
    } catch (error) {
      setNotice('')
      window.alert(error instanceof Error ? `设置保存位置失败：${error.message}` : '设置剧情数据保存位置失败，请重试')
    } finally { setWorking(false) }
  }

  const exportBackup = async () => {
    if (!window.confirm('备份文件可能包含 API 密钥、聊天内容和个人资料，请妥善保存。继续导出吗？')) return
    setWorking(true)
    setNotice('正在整理应用数据…')
    try {
      const backup = await createDeviceBackup()
      const contents = JSON.stringify(backup)
      const filename = `miru-backup-${new Date().toISOString().slice(0, 10)}.json`
      if (Capacitor.isNativePlatform()) {
        const saved = await saveNativeBackup(filename, contents)
        setNotice(saved ? '备份已保存到所选位置。' : '已取消保存。')
      } else {
        await downloadBackup(contents)
        setNotice('备份已生成，请在浏览器中选择保存位置。')
      }
    } catch (error) {
      window.alert(error instanceof Error ? `备份失败：${error.message}` : '备份失败，请稍后重试')
      setNotice('')
    } finally {
      setWorking(false)
    }
  }

  const importBackup = async (file?: File) => {
    if (!file) return
    try {
      const { backup, trailingDataIgnored } = parseDeviceBackupContents(await file.text())
      if (!window.confirm('恢复备份会覆盖本机当前的应用数据，建议先导出一份当前备份。继续恢复吗？')) return
      setWorking(true)
      if (backup.storyDataStorage && !await getStoryDataLocation()) {
        window.alert('这份备份包含剧情数据。请在系统文件夹选择器中选择一个可保存剧情数据的文件夹，然后继续恢复。')
        const location = await chooseStoryDataLocation()
        if (!location) {
          window.alert('未选择文件夹，备份未恢复。')
          return
        }
        setStoryDataLocation(location)
      }
      await restoreDeviceBackup(backup)
      window.alert(trailingDataIgnored ? '数据恢复成功。备份文件末尾存在多余的旧数据，已忽略这部分内容。应用即将重新加载。' : '数据恢复成功，应用即将重新加载。')
      window.location.reload()
    } catch (error) {
      window.alert(error instanceof Error ? `恢复失败：${error.message}` : '恢复失败，请检查备份文件')
    } finally {
      setWorking(false)
    }
  }

  const factoryReset = async () => {
    if (!window.confirm('恢复出厂设置会删除本机的聊天记录、角色、壁纸、API 配置及其他应用数据，且无法撤销。建议先备份。确定继续吗？')) return
    setWorking(true)
    try {
      await resetDeviceData()
      window.alert('应用数据已清除，应用即将重新加载。')
      window.location.reload()
    } catch (error) {
      window.alert(error instanceof Error ? `重置失败：${error.message}` : '重置失败，请关闭其他页面后重试')
      setWorking(false)
    }
  }

  return <main className="app-shell"><div className="phone settings-phone device-settings-phone" data-status-bar-color="#f7f7f8">
    <header className="settings-subheader"><button onClick={onBack} aria-label="返回设置"><ArrowLeft size={21}/></button><strong>我的设备</strong></header>
    <section className="settings-subcontent device-settings-content">
      <h2 className="device-settings-group-title">设备信息</h2>
      <div className="device-settings-card">
        <div className="device-settings-row"><span>设备名称</span><span>{deviceName}</span></div>
        <div className="device-settings-row"><span>应用版本</span><span>{appVersion}</span></div>
      </div>

      <h2 className="device-settings-group-title">数据存储</h2>
      <div className="device-settings-card">
        <button type="button" className="device-settings-action" onClick={() => void setStorySaveLocation()} disabled={working}>
          <span className="device-settings-action-icon"><FolderOpen size={18}/></span><span className="device-settings-action-copy"><strong>剧情数据保存位置</strong><small>{storyDataLocation ? `本地文件夹：${storyDataLocation.name}` : '尚未选择文件夹，剧情数据暂存在旧位置'}</small></span><ChevronRight size={18}/>
        </button>
      </div>
      <h2 className="device-settings-group-title">备份与恢复</h2>
      <div className="device-settings-card">
        <button type="button" className="device-settings-action" onClick={() => void exportBackup()} disabled={working}>
          <span className="device-settings-action-icon"><Download size={18}/></span><span className="device-settings-action-copy"><strong>备份应用数据</strong><small>选择保存文件夹和备份文件名</small></span><ChevronRight size={18}/>
        </button>
        <button type="button" className="device-settings-action" onClick={() => restoreInput.current?.click()} disabled={working}>
          <span className="device-settings-action-icon"><Upload size={18}/></span><span className="device-settings-action-copy"><strong>从备份恢复</strong><small>选择之前导出的 MIRU 备份文件</small></span><ChevronRight size={18}/>
        </button>
        <input ref={restoreInput} className="device-backup-file-input" type="file" accept=".json,application/json" onChange={(event) => { void importBackup(event.target.files?.[0]); event.target.value = '' }}/>
      </div>
      {notice && <p className="device-settings-notice"><Check size={14}/>{notice}</p>}

      <h2 className="device-settings-group-title">恢复出厂设置</h2>
      <div className="device-settings-card device-reset-card">
        <button type="button" className="device-settings-action device-reset-action" onClick={() => void factoryReset()} disabled={working}>
          <span className="device-settings-action-icon"><RotateCcw size={18}/></span><span className="device-settings-action-copy"><strong>清除应用数据</strong><small>删除此设备上的所有 MIRU 数据</small></span><ChevronRight size={18}/>
        </button>
      </div>
      <p className="device-settings-warning"><AlertTriangle size={14}/>恢复出厂设置不可撤销，请先备份需要保留的数据。</p>
      {working && <div className="device-settings-working"><Smartphone size={15}/>正在处理，请稍候…</div>}
    </section>
  </div></main>
}
