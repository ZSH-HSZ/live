import { useEffect } from 'react'

interface ToastProps {
  message: string
  isError?: boolean
  visible: boolean
  onHide: () => void
}

export function Toast({ message, isError, visible, onHide }: ToastProps) {
  useEffect(() => {
    if (!visible) return
    const timer = window.setTimeout(onHide, 2800)
    return () => window.clearTimeout(timer)
  }, [visible, onHide])

  if (!visible) return null

  return (
    <div className={`toast show${isError ? ' error' : ''}`} role="status">
      {message}
    </div>
  )
}
