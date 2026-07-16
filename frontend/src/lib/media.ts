const MTX_HLS = 'http://127.0.0.1:8888/'
const MTX_WEBRTC = 'http://127.0.0.1:8889/'

export async function checkMediaMtx(): Promise<boolean> {
  try {
    const res = await fetch(MTX_HLS, { mode: 'cors' })
    if (res.status >= 200 && res.status < 500) return true
  } catch {
    /* fallthrough */
  }
  try {
    await fetch(MTX_WEBRTC, { mode: 'no-cors' })
    return true
  } catch {
    return false
  }
}

export async function openUserCamera(): Promise<MediaStream> {
  if (
    !window.isSecureContext &&
    location.hostname !== 'localhost' &&
    location.hostname !== '127.0.0.1'
  ) {
    throw new Error('摄像头需要 HTTPS 或 localhost 访问')
  }
  return navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
    audio: true,
  })
}

export function stopMediaStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((t) => t.stop())
}

export function formatTime(iso?: string | null) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('zh-CN')
  } catch {
    return iso
  }
}

export async function copyText(text: string) {
  const value = text.trim()
  if (!value || value === '—') {
    throw new Error('没有可复制的内容')
  }
  await navigator.clipboard.writeText(value)
}
