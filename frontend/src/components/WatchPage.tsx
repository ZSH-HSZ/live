import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getLive } from '../api/client'
import type { LiveRoom } from '../api/types'
import { STATUS_LABEL } from '../api/types'
import { deleteResource, whepPlay } from '../lib/webrtc'

type Phase = 'loading' | 'connecting' | 'playing' | 'offline' | 'error'

function whepUrlFor(streamName: string) {
  const host = window.location.hostname || '127.0.0.1'
  return `http://${host}:8889/live/${streamName}/whep`
}

export function WatchPage() {
  const { id } = useParams<{ id: string }>()
  const parsed = id ? Number(id) : NaN
  const liveId = Number.isFinite(parsed) ? parsed : null
  const [live, setLive] = useState<LiveRoom | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [errorMsg, setErrorMsg] = useState('')
  const [muted, setMuted] = useState(true)

  const videoRef = useRef<HTMLVideoElement>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const resourceRef = useRef<string | null>(null)
  const retryTimerRef = useRef<number | null>(null)
  const streamNameRef = useRef<string>('')

  const cleanup = useCallback(async () => {
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    await deleteResource(resourceRef.current)
    resourceRef.current = null
    if (pcRef.current) {
      try {
        pcRef.current.close()
      } catch {
        /* ignore */
      }
      pcRef.current = null
    }
  }, [])

  const connect = useCallback(
    async (retries = 20) => {
      const streamName = streamNameRef.current
      if (!streamName) return
      setPhase((p) => (p === 'playing' ? p : 'connecting'))
      try {
        await cleanup()
        const { pc, resourceUrl } = await whepPlay(whepUrlFor(streamName), (stream) => {
          const video = videoRef.current
          if (video) {
            video.srcObject = stream
            void video.play().catch(() => {})
          }
          setPhase('playing')
        })
        pcRef.current = pc
        resourceRef.current = resourceUrl
        pc.addEventListener('connectionstatechange', () => {
          if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) {
            setPhase('offline')
            retryTimerRef.current = window.setTimeout(() => void connect(20), 2000)
          }
        })
      } catch (err) {
        if (retries > 0) {
          setPhase('offline')
          retryTimerRef.current = window.setTimeout(() => void connect(retries - 1), 2000)
          return
        }
        setPhase('error')
        setErrorMsg(err instanceof Error ? err.message : '连接失败')
      }
    },
    [cleanup],
  )

  useEffect(() => {
    if (!liveId) {
      setPhase('error')
      setErrorMsg('缺少直播 ID')
      return
    }
    void (async () => {
      try {
        const data = await getLive(liveId)
        setLive(data)
        streamNameRef.current = data.stream_name
        document.title = `${data.title} · 直播`
        void connect(20)
      } catch (err) {
        setPhase('error')
        setErrorMsg(err instanceof Error ? err.message : '直播不存在')
      }
    })()
    return () => {
      void cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveId])

  function toggleMute() {
    const video = videoRef.current
    if (!video) return
    const next = !video.muted
    video.muted = next
    setMuted(next)
    if (!next) void video.play().catch(() => {})
  }

  return (
    <div className="watch-page">
      <div className="watch-topbar">
        <div className="watch-title">
          <h1>{live?.title ?? '直播'}</h1>
          {live && (
            <div className="watch-meta">
              <span className={`status-badge ${live.status}`}>
                {STATUS_LABEL[live.status] || live.status}
              </span>
              <span>{live.anchor_name || '主播'}</span>
            </div>
          )}
        </div>
        <Link className="btn btn-ghost btn-sm" to="/">
          控制台
        </Link>
      </div>

      <div className="watch-stage">
        <video ref={videoRef} autoPlay playsInline muted={muted} />

        {phase !== 'playing' && (
          <div className="watch-overlay">
            {phase === 'loading' && <p>加载中…</p>}
            {phase === 'connecting' && <p>正在连接直播…</p>}
            {phase === 'offline' && (
              <>
                <p>主播暂未开播或连接中断</p>
                <button type="button" className="btn btn-primary" onClick={() => void connect(20)}>
                  重新连接
                </button>
              </>
            )}
            {phase === 'error' && (
              <>
                <p>{errorMsg || '无法播放'}</p>
                <button type="button" className="btn btn-primary" onClick={() => void connect(20)}>
                  重试
                </button>
              </>
            )}
          </div>
        )}

        {phase === 'playing' && (
          <button type="button" className="watch-mute" onClick={toggleMute}>
            {muted ? '🔇 点击开启声音' : '🔊 静音'}
          </button>
        )}
      </div>
    </div>
  )
}
