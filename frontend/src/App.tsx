import { useCallback, useEffect, useState } from 'react'
import { checkHealth, createLive, getLive, listLives } from './api/client'
import type { LiveRoom } from './api/types'
import { CreateLiveForm } from './components/CreateLiveForm'
import { LiveDetail } from './components/LiveDetail'
import { LiveList } from './components/LiveList'
import { Toast } from './components/Toast'
import { Topbar } from './components/Topbar'
import { checkMediaMtx } from './lib/media'

function App() {
  const [lives, setLives] = useState<LiveRoom[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [current, setCurrent] = useState<LiveRoom | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [apiOk, setApiOk] = useState(false)
  const [mtxOk, setMtxOk] = useState<boolean | null>(null)
  const [streamMode, setStreamMode] = useState('本地推流')
  const [toast, setToast] = useState<{ message: string; isError?: boolean; visible: boolean }>({
    message: '',
    visible: false,
  })

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError, visible: true })
  }, [])

  const hideToast = useCallback(() => {
    setToast((prev) => ({ ...prev, visible: false }))
  }, [])

  const reloadLives = useCallback(async () => {
    const data = await listLives(statusFilter || undefined)
    setLives(data.list || [])
  }, [statusFilter])

  const selectLive = useCallback(
    async (id: number) => {
      setSelectedId(id)
      const live = await getLive(id)
      setCurrent(live)
    },
    [],
  )

  useEffect(() => {
    void (async () => {
      setApiOk(await checkHealth())
      setMtxOk(await checkMediaMtx())
      try {
        await reloadLives()
      } catch (err) {
        showToast(err instanceof Error ? err.message : '加载失败', true)
      }
    })()
  }, [reloadLives, showToast])

  useEffect(() => {
    void reloadLives().catch((err) => showToast(err instanceof Error ? err.message : '加载失败', true))
  }, [statusFilter, reloadLives, showToast])

  async function handleCreate(payload: Record<string, string>) {
    const live = await createLive(payload)
    showToast('直播间已创建')
    await reloadLives()
    await selectLive(live.id)
  }

  function handleDeleted() {
    setSelectedId(null)
    setCurrent(null)
  }

  return (
    <>
      <div className="bg-grid" aria-hidden="true" />
      <div className="bg-glow" aria-hidden="true" />

      <Topbar
        apiOk={apiOk}
        mtxOk={mtxOk}
        streamMode={streamMode}
      />

      <main className="layout">
        <CreateLiveForm onCreate={handleCreate} />
        <LiveList
          lives={lives}
          selectedId={selectedId}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          onRefresh={() => void reloadLives().then(() => showToast('列表已刷新'))}
          onSelect={(id) => void selectLive(id).catch((err) => showToast(err.message, true))}
        />
        <LiveDetail
          live={current}
          onToast={showToast}
          onLiveUpdated={setCurrent}
          onDeleted={handleDeleted}
          onReloadList={reloadLives}
          onStreamModeChange={setStreamMode}
        />
      </main>

      <Toast
        message={toast.message}
        isError={toast.isError}
        visible={toast.visible}
        onHide={hideToast}
      />
    </>
  )
}

export default App
