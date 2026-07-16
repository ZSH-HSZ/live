import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteLive,
  getCameraPushState,
  getLive,
  getPullUrls,
  getPushUrl,
  listCameras,
  startCameraPush,
  stopCameraPush,
} from '../api/client'
import type { CameraDevice, LiveRoom, PullUrlsInfo, PushUrlInfo } from '../api/types'
import { STATUS_LABEL } from '../api/types'
import { copyText, formatTime } from '../lib/media'
import { deleteResource, localMediaUrl, whepPlay } from '../lib/webrtc'

interface LiveDetailProps {
  live: LiveRoom | null
  onToast: (message: string, isError?: boolean) => void
  onLiveUpdated: (live: LiveRoom) => void
  onDeleted: () => void
  onReloadList: () => Promise<void>
  onStreamModeChange?: (mode: string) => void
}

export function LiveDetail({
  live,
  onToast,
  onLiveUpdated,
  onDeleted,
  onReloadList,
  onStreamModeChange,
}: LiveDetailProps) {
  const [push, setPush] = useState<PushUrlInfo | null>(null)
  const [pull, setPull] = useState<PullUrlsInfo | null>(null)
  const [pushError, setPushError] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [viewerVisible, setViewerVisible] = useState(false)
  const [cameras, setCameras] = useState<CameraDevice[]>([])
  const [selectedDevice, setSelectedDevice] = useState('')
  const [loadingCameras, setLoadingCameras] = useState(false)
  const [starting, setStarting] = useState(false)
  const [shareUrl, setShareUrl] = useState('')

  const playerRef = useRef<HTMLVideoElement>(null)
  const viewerPcRef = useRef<RTCPeerConnection | null>(null)
  const whepResourceRef = useRef<string | null>(null)
  const playTimerRef = useRef<number | null>(null)

  const resetViewer = useCallback(async () => {
    if (playTimerRef.current) {
      window.clearTimeout(playTimerRef.current)
      playTimerRef.current = null
    }
    await deleteResource(whepResourceRef.current)
    whepResourceRef.current = null
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.close()
      } catch {
        /* ignore */
      }
      viewerPcRef.current = null
    }
    const player = playerRef.current
    if (player) {
      player.srcObject = null
      player.removeAttribute('src')
      player.load()
    }
    setViewerVisible(false)
  }, [])

  const loadPush = useCallback(async (id: number) => {
    try {
      const data = await getPushUrl(id)
      setPush(data)
      setPushError(data.hint || (data.expire_at ? `推流鉴权过期：${formatTime(data.expire_at)}` : ''))
      onStreamModeChange?.(data.mode === 'local' ? '本地推流 · MediaMTX' : 'CDN 推流')
    } catch (err) {
      setPush(null)
      setPushError(err instanceof Error ? err.message : '加载失败')
    }
  }, [onStreamModeChange])

  const loadPull = useCallback(async (id: number) => {
    const data = await getPullUrls(id)
    setPull(data)
  }, [])

  const loadCameras = useCallback(async () => {
    setLoadingCameras(true)
    try {
      const devices = await listCameras()
      setCameras(devices)
      setSelectedDevice((prev) => {
        if (prev && devices.some((d) => d.index === prev)) return prev
        return devices[0]?.index ?? ''
      })
    } catch (err) {
      setCameras([])
      onToast(err instanceof Error ? err.message : '获取摄像头失败', true)
    } finally {
      setLoadingCameras(false)
    }
  }, [onToast])

  useEffect(() => {
    void loadCameras()
  }, [loadCameras])

  useEffect(() => {
    if (!live) {
      setPush(null)
      setPull(null)
      setPushError('')
      setPublishing(false)
      return
    }
    setShareUrl('')
    void (async () => {
      await resetViewer()
      await loadPush(live.id)
      await loadPull(live.id)
      try {
        const state = await getCameraPushState(live.id)
        setPublishing(state.pushing)
        if (state.pushing) playTimerRef.current = window.setTimeout(() => void playViewer(10), 200)
      } catch {
        setPublishing(false)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.id])

  useEffect(() => {
    return () => {
      void resetViewer()
    }
  }, [resetViewer])

  async function playViewer(retries = 0) {
    let url = pull?.urls?.whep || localMediaUrl('whep', live?.stream_name)
    if (url && !url.includes('/live/') && live?.stream_name) {
      url = localMediaUrl('whep', live.stream_name)
    }
    if (!url) {
      onToast('暂无 WHEP 地址', true)
      return
    }

    try {
      await resetViewer()
      const { pc, resourceUrl } = await whepPlay(url, (stream) => {
        const player = playerRef.current
        if (player) {
          player.srcObject = stream
          player.muted = true
          void player.play().catch(() => {})
        }
        setViewerVisible(true)
      })
      viewerPcRef.current = pc
      whepResourceRef.current = resourceUrl
    } catch (err) {
      if (retries > 0) {
        playTimerRef.current = window.setTimeout(() => void playViewer(retries - 1), 250)
        return
      }
      onToast(err instanceof Error ? err.message : '观众端连接失败', true)
      setViewerVisible(false)
    }
  }

  async function refreshLive(id: number) {
    try {
      const updated = await getLive(id)
      onLiveUpdated(updated)
      await onReloadList()
    } catch {
      /* ignore */
    }
  }

  async function handleStartPublish() {
    if (!live) return
    if (!selectedDevice) {
      onToast('请先选择摄像头', true)
      return
    }
    setStarting(true)
    try {
      await startCameraPush(live.id, selectedDevice)
      setPublishing(true)
      await refreshLive(live.id)
      onToast('已开始推流（服务端 Python）')
      playTimerRef.current = window.setTimeout(() => void playViewer(15), 400)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '开始推流失败', true)
    } finally {
      setStarting(false)
    }
  }

  async function handleStopPublish(silent = false) {
    if (!live) return
    try {
      await stopCameraPush(live.id)
    } catch {
      /* ignore */
    }
    setPublishing(false)
    await resetViewer()
    await refreshLive(live.id)
    if (!silent) onToast('已停止推流')
  }

  async function handleDelete() {
    if (!live) return
    if (!confirm('确认删除该直播？')) return
    if (publishing) await handleStopPublish(true)
    try {
      await deleteLive(live.id)
      onToast('已删除')
      onDeleted()
      await onReloadList()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败', true)
    }
  }

  async function handleCopy(text: string) {
    try {
      await copyText(text)
      onToast('已复制')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '复制失败', true)
    }
  }

  function resolveShareUrl() {
    if (!live) return null
    return `${window.location.origin}/watch/${live.id}`
  }

  async function handleCopyShare() {
    const url = resolveShareUrl()
    if (!url) {
      onToast('暂无直播链接', true)
      return
    }
    setShareUrl(url)
    try {
      await copyText(url)
      onToast('直播链接已复制')
    } catch {
      onToast('已生成直播链接，可手动复制', true)
    }
  }

  if (!live) {
    return (
      <section className="panel detail-panel">
        <div className="panel-head">
          <h2>摄像头直播</h2>
          <p>从列表中选择一场直播。</p>
        </div>
        <div className="empty">选择直播后，可选择摄像头并用服务端推流。</div>
      </section>
    )
  }

  const canPublish = !publishing && !starting && Boolean(selectedDevice) && live.status !== 'ended'

  return (
    <section className="panel detail-panel">
      <div className="panel-head">
        <h2>摄像头直播</h2>
        <p>选择摄像头 → 开始直播（服务端 Python 推流）→ 下方看观众端画面</p>
      </div>

      <div className="detail-body">
        <div className="detail-title-row">
          <div>
            <h3>{live.title}</h3>
            <div className="meta-line">
              <span className={`status-badge ${live.status}`}>
                {STATUS_LABEL[live.status] || live.status}
              </span>
              <span>{live.anchor_name || '主播'} · {live.anchor_id}</span>
              <span className="mono">{live.stream_name}</span>
            </div>
          </div>
        </div>

        <div className="stream-block camera-block">
          <div className="block-head">
            <h4>摄像头开播</h4>
            <span className="hint">服务端用 push_camera_whip.py 推流，观众端 WHEP 低延时预览</span>
          </div>
          <div className="player-shell viewer-shell">
            <video ref={playerRef} autoPlay playsInline muted />
            {!viewerVisible && (
              <div className="player-overlay">
                <p>{publishing ? '正在连接观众端画面（WHEP）…' : '观众端低延时预览（WHEP）'}</p>
              </div>
            )}
            <span className={`cam-badge${publishing ? ' live' : ''}`}>
              {publishing ? '推流中' : '未推流'}
            </span>
          </div>
          <div className="actions cam-actions">
            <select
              className="cam-select"
              value={selectedDevice}
              disabled={publishing || starting || loadingCameras}
              onChange={(e) => setSelectedDevice(e.target.value)}
            >
              {cameras.length === 0 && <option value="">（未检测到摄像头）</option>}
              {cameras.map((d) => (
                <option key={d.index} value={d.index}>
                  [{d.index}] {d.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={publishing || loadingCameras}
              onClick={() => void loadCameras()}
            >
              {loadingCameras ? '刷新中…' : '刷新设备'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canPublish}
              onClick={() => void handleStartPublish()}
            >
              {starting ? '启动中…' : '开始直播'}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={!publishing}
              onClick={() => void handleStopPublish()}
            >
              停止直播
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void playViewer(3)}>
              刷新观众画面
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void handleCopyShare()}>
              复制直播链接
            </button>
          </div>
          {shareUrl && (
            <div className="share-link">
              <label>直播链接（打开即可观看）</label>
              <div className="copy-row">
                <code>{shareUrl}</code>
                <a className="btn btn-ghost btn-sm" href={shareUrl} target="_blank" rel="noreferrer">
                  打开
                </a>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy(shareUrl)}>
                  复制
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="stream-block">
          <div className="block-head">
            <h4>OBS 推流（可选）</h4>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={live.status === 'ended'}
              onClick={() => void loadPush(live.id).then(() => onToast('推流信息已刷新'))}
            >
              刷新
            </button>
          </div>
          <div className="field-copy">
            <label>服务器</label>
            <div className="copy-row">
              <code>{push?.rtmp_server ?? '—'}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy(push?.rtmp_server ?? '')}>
                复制
              </button>
            </div>
          </div>
          <div className="field-copy">
            <label>串流密钥</label>
            <div className="copy-row">
              <code>{push?.stream_key ?? '—'}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy(push?.stream_key ?? '')}>
                复制
              </button>
            </div>
          </div>
          <div className="field-copy">
            <label>WHIP 地址（浏览器推流）</label>
            <div className="copy-row">
              <code>{push?.whip_url ?? '—'}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy(push?.whip_url ?? '')}>
                复制
              </button>
            </div>
          </div>
          <p className="expire">{pushError}</p>
        </div>

        <div className="stream-block">
          <div className="block-head">
            <h4>拉流地址</h4>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void loadPull(live.id).then(() => onToast('拉流地址已刷新'))}
            >
              刷新
            </button>
          </div>
          <div className="pull-grid">
            {Object.entries(pull?.urls ?? {}).map(([proto, url]) => (
              <div key={proto} className="pull-item">
                <span className="proto">{proto.toUpperCase()}</span>
                <code>{url}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopy(url)}>
                  复制
                </button>
              </div>
            ))}
          </div>
          <p className="expire">
            {pull?.hint || (pull?.expire_at ? `拉流鉴权过期：${formatTime(pull.expire_at)}` : '')}
          </p>
        </div>

        <div className="danger-zone">
          <button type="button" className="btn btn-ghost btn-danger-text" onClick={() => void handleDelete()}>
            删除本场直播
          </button>
        </div>
      </div>
    </section>
  )
}
