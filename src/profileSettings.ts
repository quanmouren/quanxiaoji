const WECHAT_ID_KEY = 'mira-profile-wechat-id'
const DEFAULT_WECHAT_ID = 'wxid_user_001'

export function getProfileWechatId() {
  const savedId = localStorage.getItem(WECHAT_ID_KEY)
  if (savedId === 'wxid_mira_001') {
    localStorage.setItem(WECHAT_ID_KEY, DEFAULT_WECHAT_ID)
    return DEFAULT_WECHAT_ID
  }
  return savedId || DEFAULT_WECHAT_ID
}
