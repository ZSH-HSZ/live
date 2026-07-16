import { useState, type FormEvent } from 'react'

interface CreateLiveFormProps {
  onCreate: (payload: Record<string, string>) => Promise<void>
}

export function CreateLiveForm({ onCreate }: CreateLiveFormProps) {
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const payload = Object.fromEntries(form.entries()) as Record<string, string>
    Object.keys(payload).forEach((k) => {
      if (!String(payload[k]).trim()) delete payload[k]
    })

    setSubmitting(true)
    try {
      await onCreate(payload)
      e.currentTarget.reset()
      const anchorId = e.currentTarget.elements.namedItem('anchor_id') as HTMLInputElement
      const anchorName = e.currentTarget.elements.namedItem('anchor_name') as HTMLInputElement
      if (anchorId) anchorId.value = 'u1001'
      if (anchorName) anchorName.value = '本地主播'
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="panel create-panel">
      <div className="panel-head">
        <h2>创建直播</h2>
        <p>创建后点选列表，用摄像头一键开播（需先启动 MediaMTX）。</p>
      </div>
      <form className="form" onSubmit={handleSubmit}>
        <label>
          <span>直播标题 *</span>
          <input name="title" type="text" placeholder="例如：摄像头 Demo" required maxLength={128} />
        </label>
        <div className="form-row">
          <label>
            <span>主播 ID *</span>
            <input name="anchor_id" type="text" placeholder="u1001" required maxLength={64} defaultValue="u1001" />
          </label>
          <label>
            <span>主播昵称</span>
            <input name="anchor_name" type="text" placeholder="可选" maxLength={64} defaultValue="本地主播" />
          </label>
        </div>
        <label>
          <span>简介</span>
          <textarea name="description" rows={2} placeholder="一句话介绍本场直播" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          创建直播间
        </button>
      </form>
      <div className="setup-tip">
        <strong>本机收流服务</strong>
        <code>./scripts/start-mediamtx.sh</code>
        <span>或</span>
        <code>docker compose up -d</code>
      </div>
    </section>
  )
}
