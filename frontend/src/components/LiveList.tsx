import type { LiveRoom } from '../api/types'
import { STATUS_LABEL } from '../api/types'

interface LiveListProps {
  lives: LiveRoom[]
  selectedId: number | null
  statusFilter: string
  onStatusFilterChange: (value: string) => void
  onRefresh: () => void
  onSelect: (id: number) => void
}

export function LiveList({
  lives,
  selectedId,
  statusFilter,
  onStatusFilterChange,
  onRefresh,
  onSelect,
}: LiveListProps) {
  return (
    <section className="panel list-panel">
      <div className="panel-head row">
        <div>
          <h2>直播列表</h2>
          <p>选择一场，右侧摄像头开播。</p>
        </div>
        <div className="filters">
          <select value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
            <option value="">全部状态</option>
            <option value="idle">未开播</option>
            <option value="living">直播中</option>
            <option value="paused">已暂停</option>
            <option value="ended">已结束</option>
          </select>
          <button type="button" className="btn btn-ghost" onClick={onRefresh}>
            刷新
          </button>
        </div>
      </div>
      <div className="live-list">
        {lives.map((live) => (
          <button
            key={live.id}
            type="button"
            className={`live-item${live.id === selectedId ? ' active' : ''}`}
            onClick={() => onSelect(live.id)}
          >
            <h3>{live.title}</h3>
            <div className="sub">
              <span className={`status-badge ${live.status}`}>
                {STATUS_LABEL[live.status] || live.status}
              </span>
              <span>{live.anchor_name || live.anchor_id}</span>
              <span>#{live.id}</span>
            </div>
          </button>
        ))}
      </div>
      {lives.length === 0 && <div className="empty">暂无直播，先在左侧创建一个。</div>}
    </section>
  )
}
