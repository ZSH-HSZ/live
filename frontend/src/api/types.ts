export type LiveStatus = 'idle' | 'living' | 'paused' | 'ended'

export interface LiveRoom {
  id: number
  title: string
  cover_url?: string | null
  description?: string | null
  anchor_id: string
  anchor_name?: string | null
  stream_name: string
  status: LiveStatus
  replay_url?: string | null
  replay_duration?: number | null
  started_at?: string | null
  ended_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  has_replay?: boolean
}

export interface LiveListResult {
  list: LiveRoom[]
  pagination: {
    page: number
    page_size: number
    total: number
    total_pages: number
  }
}

export interface PushUrlInfo {
  live_id: number
  stream_name: string
  mode?: string
  protocol?: string
  rtmp_server: string
  stream_key: string
  push_url?: string
  whip_url?: string
  expire_at?: string | null
  auth?: Record<string, string>
  hint?: string
}

export interface PullUrlsInfo {
  live_id: number
  status: string
  mode?: string
  stream_name?: string
  path?: string
  urls: Record<string, string>
  expire_at?: string | null
  auth?: Record<string, string>
  hint?: string
}

export interface CameraDevice {
  index: string
  name: string
}

export interface CameraPushState {
  live_id: number
  stream_name?: string
  whip_url?: string
  device?: string
  pid?: number
  pushing: boolean
}

export interface ApiEnvelope<T> {
  code: number
  message: string
  data: T
}

export const STATUS_LABEL: Record<LiveStatus, string> = {
  idle: '未开播',
  living: '直播中',
  paused: '已暂停',
  ended: '已结束',
}
