import { registerPlugin } from '@capacitor/core'

type ChooseBackupLocationResult = { uri: string | null }

interface NativeBackupPlugin {
  chooseBackupLocation(options: { filename: string }): Promise<ChooseBackupLocationResult>
  beginBackupWrite(options: { id: string; uri: string }): Promise<void>
  writeBackupChunk(options: { id: string; chunk: string }): Promise<void>
  finishBackupWrite(options: { id: string }): Promise<void>
  cancelBackupWrite(options: { id: string }): Promise<void>
}

export const NativeBackup = registerPlugin<NativeBackupPlugin>('NativeBackup')

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index])
  return btoa(binary)
}

export async function saveNativeBackup(filename: string, contents: string): Promise<boolean> {
  const { uri } = await NativeBackup.chooseBackupLocation({ filename })
  if (!uri) return false

  const id = `backup-${Date.now()}-${Math.random().toString(36).slice(2)}`
  await NativeBackup.beginBackupWrite({ id, uri })
  try {
    const bytes = new TextEncoder().encode(contents)
    const chunkSize = 48 * 1024
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      await NativeBackup.writeBackupChunk({ id, chunk: encodeBase64(bytes.subarray(offset, offset + chunkSize)) })
    }
    await NativeBackup.finishBackupWrite({ id })
    return true
  } catch (error) {
    await NativeBackup.cancelBackupWrite({ id }).catch(() => {})
    throw error
  }
}
