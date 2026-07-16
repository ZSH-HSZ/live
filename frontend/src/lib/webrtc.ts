export function rtcConfig(): RTCConfiguration {
  return { iceServers: [], bundlePolicy: 'max-bundle' }
}

export function waitIceGatheringComplete(pc: RTCPeerConnection, timeoutMs = 800) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs)
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer)
        resolve()
      }
    })
  })
}

export function preferH264(pc: RTCPeerConnection) {
  try {
    const caps = RTCRtpSender.getCapabilities('video')
    if (!caps?.codecs?.length) return
    const h264 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === 'video/h264')
    const rest = caps.codecs.filter((c) => {
      const m = c.mimeType.toLowerCase()
      return m !== 'video/vp8' && m !== 'video/vp9' && m !== 'video/av1' && m !== 'video/h264'
    })
    if (!h264.length) return
    pc.getTransceivers().forEach((t) => {
      if (t.sender?.track?.kind === 'video' && t.setCodecPreferences) {
        t.setCodecPreferences([...h264, ...rest])
      }
    })
  } catch {
    /* ignore */
  }
}

export function absolutizeUrl(maybeRelative: string | null, base: string) {
  if (!maybeRelative) return null
  try {
    return new URL(maybeRelative, base).href
  } catch {
    return maybeRelative
  }
}

export function localStreamPath(streamName?: string | null) {
  if (!streamName) return null
  if (streamName.startsWith('live/')) return streamName
  return `live/${streamName}`
}

export function localMediaUrl(
  kind: 'whip' | 'whep' | 'hls',
  streamName?: string | null,
) {
  const path = localStreamPath(streamName)
  if (!path) return null
  if (kind === 'whep') return `http://127.0.0.1:8889/${path}/whep`
  if (kind === 'whip') return `http://127.0.0.1:8889/${path}/whip`
  return `http://127.0.0.1:8888/${path}/index.m3u8`
}

export async function whipPublish(
  whipUrl: string,
  localStream: MediaStream,
): Promise<{ pc: RTCPeerConnection; resourceUrl: string | null }> {
  const pc = new RTCPeerConnection(rtcConfig())
  localStream.getTracks().forEach((track) => {
    pc.addTransceiver(track, { direction: 'sendonly', streams: [localStream] })
  })
  preferH264(pc)

  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  await waitIceGatheringComplete(pc)

  const res = await fetch(whipUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: pc.localDescription?.sdp ?? '',
  })
  if (!res.ok) {
    const text = await res.text()
    pc.close()
    throw new Error(`WHIP 推流失败 (${res.status}): ${text.slice(0, 120)}`)
  }

  const answerSdp = await res.text()
  const resourceUrl = absolutizeUrl(res.headers.get('Location'), whipUrl)
  await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp })
  return { pc, resourceUrl }
}

export async function whepPlay(
  whepUrl: string,
  onTrack: (stream: MediaStream) => void,
): Promise<{ pc: RTCPeerConnection; resourceUrl: string | null }> {
  const pc = new RTCPeerConnection(rtcConfig())
  pc.addTransceiver('video', { direction: 'recvonly' })
  pc.addTransceiver('audio', { direction: 'recvonly' })
  pc.ontrack = (ev) => {
    onTrack(ev.streams[0] || new MediaStream([ev.track]))
  }

  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  await waitIceGatheringComplete(pc)

  const res = await fetch(whepUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: pc.localDescription?.sdp ?? '',
  })
  if (!res.ok) {
    const text = await res.text()
    pc.close()
    throw new Error(`WHEP 拉流失败 (${res.status}): ${text.slice(0, 120)}`)
  }

  const resourceUrl = absolutizeUrl(res.headers.get('Location'), whepUrl)
  const answer = await res.text()
  await pc.setRemoteDescription({ type: 'answer', sdp: answer })
  return { pc, resourceUrl }
}

export async function deleteResource(url: string | null | undefined) {
  if (!url) return
  try {
    await fetch(url, { method: 'DELETE' })
  } catch {
    /* ignore */
  }
}
