import { registerPlugin } from '@capacitor/core'

interface NativeStatusBarPlugin {
  setBackground(options: { color: string }): Promise<void>
}

export const NativeStatusBar = registerPlugin<NativeStatusBarPlugin>('NativeStatusBar')
