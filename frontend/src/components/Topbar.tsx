interface TopbarProps {
  apiOk: boolean
  mtxOk: boolean | null
  streamMode: string
}

export function Topbar({ apiOk, mtxOk, streamMode }: TopbarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" />
        <div>
          <h1>StreamDesk</h1>
          <p>低延时 · 摄像头 WHIP / WHEP</p>
        </div>
      </div>
      <div className="topbar-meta">
        <span className={`pill${mtxOk ? ' ok' : ''}`}>
          {mtxOk === null ? 'MediaMTX 检测中…' : mtxOk ? 'MediaMTX 就绪' : 'MediaMTX 未启动'}
        </span>
        <span className="pill ok">{streamMode}</span>
        <span className={`pill${apiOk ? ' ok' : ''}`}>
          {apiOk ? 'API 已连接' : 'API 不可用'}
        </span>
      </div>
    </header>
  )
}
