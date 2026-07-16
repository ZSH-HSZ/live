import type {
  ApiEnvelope,
  CameraDevice,
  CameraPushState,
  LiveListResult,
  LiveRoom,
  PullUrlsInfo,
  PushUrlInfo,
} from './types'

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  })
  const data = (await res.json().catch(() => ({}))) as ApiEnvelope<T>
  if (!res.ok || data.code !== 0) {
    throw new Error(data.message || `请求失败 (${res.status})`)
  }
  return data.data
}

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch('/health')
    const data = (await res.json()) as ApiEnvelope<{ status: string }>
    return data.code === 0
  } catch {
    return false
  }
}

export function listLives(status?: string) {
  const query = new URLSearchParams({ page: '1', page_size: '50' })
  if (status) query.set('status', status)
  return request<LiveListResult>(`/api/lives?${query}`)
}

export function getLive(id: number) {
  return request<LiveRoom>(`/api/lives/${id}`)
}

export function createLive(payload: Record<string, string>) {
  return request<LiveRoom>('/api/lives', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteLive(id: number) {
  return request<null>(`/api/lives/${id}`, { method: 'DELETE' })
}

export function startLive(id: number) {
  return request<LiveRoom>(`/api/lives/${id}/start`, { method: 'POST' })
}

export function stopLive(id: number) {
  return request<LiveRoom>(`/api/lives/${id}/stop`, { method: 'POST' })
}

export function getPushUrl(id: number) {
  return request<PushUrlInfo>(`/api/lives/${id}/push-url`)
}

export function getPullUrls(id: number) {
  return request<PullUrlsInfo>(`/api/lives/${id}/pull-urls`)
}

export async function listCameras() {
  const data = await request<{ devices: CameraDevice[] }>('/api/cameras')
  return data.devices
}

export function startCameraPush(id: number, device: string) {
  return request<CameraPushState>(`/api/lives/${id}/push/start`, {
    method: 'POST',
    body: JSON.stringify({ device }),
  })
}

export function stopCameraPush(id: number) {
  return request<CameraPushState>(`/api/lives/${id}/push/stop`, { method: 'POST' })
}

export function getCameraPushState(id: number) {
  return request<CameraPushState>(`/api/lives/${id}/push/state`)
}
