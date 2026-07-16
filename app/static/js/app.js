const API = "/api";

const state = {
  lives: [],
  selectedId: null,
  current: null,
  push: null,
  pull: null,
  hls: null,
  localStream: null,
  pc: null,
  viewerPc: null,
  whipResource: null,
  whepResource: null,
  publishing: false,
  playTimer: null,
};

const el = {
  apiStatus: document.getElementById("apiStatus"),
  mtxStatus: document.getElementById("mtxStatus"),
  streamMode: document.getElementById("streamMode"),
  createForm: document.getElementById("createForm"),
  createBtn: document.getElementById("createBtn"),
  liveList: document.getElementById("liveList"),
  listEmpty: document.getElementById("listEmpty"),
  statusFilter: document.getElementById("statusFilter"),
  refreshBtn: document.getElementById("refreshBtn"),
  detailEmpty: document.getElementById("detailEmpty"),
  detailBody: document.getElementById("detailBody"),
  detailHint: document.getElementById("detailHint"),
  detailTitle: document.getElementById("detailTitle"),
  detailStatus: document.getElementById("detailStatus"),
  detailAnchor: document.getElementById("detailAnchor"),
  detailStream: document.getElementById("detailStream"),
  rtmpServer: document.getElementById("rtmpServer"),
  streamKey: document.getElementById("streamKey"),
  whipUrl: document.getElementById("whipUrl"),
  pushExpire: document.getElementById("pushExpire"),
  pullUrls: document.getElementById("pullUrls"),
  pullExpire: document.getElementById("pullExpire"),
  reloadPushBtn: document.getElementById("reloadPushBtn"),
  reloadPullBtn: document.getElementById("reloadPullBtn"),
  openCamBtn: document.getElementById("openCamBtn"),
  startPublishBtn: document.getElementById("startPublishBtn"),
  stopPublishBtn: document.getElementById("stopPublishBtn"),
  playHlsBtn: document.getElementById("playHlsBtn"),
  localPreview: document.getElementById("localPreview"),
  camOverlay: document.getElementById("camOverlay"),
  publishBadge: document.getElementById("publishBadge"),
  player: document.getElementById("player"),
  playerOverlay: document.getElementById("playerOverlay"),
  deleteBtn: document.getElementById("deleteBtn"),
  toast: document.getElementById("toast"),
};

const STATUS_LABEL = {
  idle: "未开播",
  living: "直播中",
  paused: "已暂停",
  ended: "已结束",
};

function toast(message, isError = false) {
  el.toast.textContent = message;
  el.toast.classList.toggle("error", isError);
  el.toast.classList.remove("hidden");
  requestAnimationFrame(() => el.toast.classList.add("show"));
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    el.toast.classList.remove("show");
    setTimeout(() => el.toast.classList.add("hidden"), 200);
  }, 2800);
}

async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 0) {
    throw new Error(data.message || `请求失败 (${res.status})`);
  }
  return data.data;
}

async function checkHealth() {
  try {
    const res = await fetch("/health");
    const data = await res.json();
    if (data.code === 0) {
      el.apiStatus.textContent = "API 已连接";
      el.apiStatus.classList.add("ok");
      return;
    }
  } catch (_) {
    /* ignore */
  }
  el.apiStatus.textContent = "API 不可用";
  el.apiStatus.classList.remove("ok");
}

async function checkMediaMtx() {
  try {
    const res = await fetch("http://127.0.0.1:8888/", { mode: "cors" });
    // 200 / 404 都说明服务在听
    if (res.status >= 200 && res.status < 500) {
      el.mtxStatus.textContent = "MediaMTX 就绪";
      el.mtxStatus.classList.add("ok");
      return true;
    }
  } catch (_) {
    /* fallthrough */
  }
  // HLS 根路径可能无 CORS，再探测 WHIP 端口
  try {
    await fetch("http://127.0.0.1:8889/", { mode: "no-cors" });
    el.mtxStatus.textContent = "MediaMTX 疑似就绪";
    el.mtxStatus.classList.add("ok");
    return true;
  } catch (_) {
    /* ignore */
  }
  el.mtxStatus.textContent = "MediaMTX 未启动";
  el.mtxStatus.classList.remove("ok");
  return false;
}

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("zh-CN");
  } catch {
    return iso;
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderList() {
  const items = state.lives;
  el.liveList.innerHTML = "";
  el.listEmpty.classList.toggle("hidden", items.length > 0);

  items.forEach((live) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `live-item${live.id === state.selectedId ? " active" : ""}`;
    btn.innerHTML = `
      <h3>${escapeHtml(live.title)}</h3>
      <div class="sub">
        <span class="status-badge ${live.status}">${STATUS_LABEL[live.status] || live.status}</span>
        <span>${escapeHtml(live.anchor_name || live.anchor_id)}</span>
        <span>#${live.id}</span>
      </div>
    `;
    btn.addEventListener("click", () => selectLive(live.id));
    el.liveList.appendChild(btn);
  });
}

async function loadLives() {
  const status = el.statusFilter.value;
  const query = new URLSearchParams({ page: "1", page_size: "50" });
  if (status) query.set("status", status);
  const data = await api(`/lives?${query}`);
  state.lives = data.list || [];
  renderList();
}

async function selectLive(id) {
  if (state.publishing) {
    await stopPublish({ silent: true });
  }
  state.selectedId = id;
  renderList();
  el.detailEmpty.classList.add("hidden");
  el.detailBody.classList.remove("hidden");
  el.detailHint.textContent = "打开摄像头 → 开始直播 → 右侧看观众端画面";

  const live = await api(`/lives/${id}`);
  state.current = live;
  renderDetailMeta(live);
  await Promise.all([loadPush(id), loadPull(id)]);
  resetPlayer();
  updatePublishUi();
}

function renderDetailMeta(live) {
  el.detailTitle.textContent = live.title;
  el.detailStatus.textContent = STATUS_LABEL[live.status] || live.status;
  el.detailStatus.className = `status-badge ${live.status}`;
  el.detailAnchor.textContent = `${live.anchor_name || "主播"} · ${live.anchor_id}`;
  el.detailStream.textContent = live.stream_name;
  el.reloadPushBtn.disabled = live.status === "ended";
}

async function loadPush(id) {
  try {
    const push = await api(`/lives/${id}/push-url`);
    state.push = push;
    el.rtmpServer.textContent = push.rtmp_server;
    el.streamKey.textContent = push.stream_key;
    el.whipUrl.textContent = push.whip_url || "—";
    el.pushExpire.textContent = push.hint
      || (push.expire_at ? `推流鉴权过期：${formatTime(push.expire_at)}` : "");
    if (el.streamMode) {
      el.streamMode.textContent = push.mode === "local" ? "本地推流 · MediaMTX" : "CDN 推流";
      el.streamMode.classList.add("ok");
    }
  } catch (err) {
    el.rtmpServer.textContent = "—";
    el.streamKey.textContent = "—";
    el.whipUrl.textContent = "—";
    el.pushExpire.textContent = err.message;
  }
}

async function loadPull(id) {
  const pull = await api(`/lives/${id}/pull-urls`);
  state.pull = pull;
  el.pullExpire.textContent = pull.hint
    || (pull.expire_at ? `拉流鉴权过期：${formatTime(pull.expire_at)}` : "");
  el.pullUrls.innerHTML = "";

  Object.entries(pull.urls || {}).forEach(([proto, url]) => {
    const row = document.createElement("div");
    row.className = "pull-item";
    const codeId = `pull-${proto}`;
    row.innerHTML = `
      <span class="proto">${proto.toUpperCase()}</span>
      <code id="${codeId}">${escapeHtml(url)}</code>
      <button type="button" class="btn btn-ghost btn-sm" data-copy="${codeId}">复制</button>
    `;
    el.pullUrls.appendChild(row);
  });
}

function resetPlayer() {
  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }
  if (state.whepResource) {
    fetch(state.whepResource, { method: "DELETE" }).catch(() => {});
    state.whepResource = null;
  }
  if (state.viewerPc) {
    try {
      state.viewerPc.close();
    } catch (_) {
      /* ignore */
    }
    state.viewerPc = null;
  }
  clearTimeout(state.playTimer);
  el.player.srcObject = null;
  el.player.removeAttribute("src");
  el.player.load();
  el.playerOverlay.classList.remove("hidden");
}

function preferH264(pc) {
  try {
    const caps = RTCRtpSender.getCapabilities("video");
    if (!caps?.codecs?.length) return;
    const h264 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === "video/h264");
    const rest = caps.codecs.filter((c) => {
      const m = c.mimeType.toLowerCase();
      return m !== "video/vp8" && m !== "video/vp9" && m !== "video/av1" && m !== "video/h264";
    });
    if (!h264.length) return;
    pc.getTransceivers().forEach((t) => {
      if (t.sender?.track?.kind === "video" && t.setCodecPreferences) {
        t.setCodecPreferences([...h264, ...rest]);
      }
    });
  } catch (_) {
    /* 部分浏览器不支持，忽略 */
  }
}

function updatePublishUi() {
  const hasCam = Boolean(state.localStream);
  const publishing = state.publishing;
  el.startPublishBtn.disabled = !hasCam || publishing || !state.selectedId || state.current?.status === "ended";
  el.stopPublishBtn.disabled = !publishing;
  el.openCamBtn.textContent = hasCam ? "切换/重开摄像头" : "打开摄像头";
  el.publishBadge.textContent = publishing ? "推流中" : "未推流";
  el.publishBadge.classList.toggle("live", publishing);
  el.camOverlay.classList.toggle("hidden", hasCam);
}

async function openCamera() {
  if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
    toast("摄像头需要 HTTPS 或 localhost 访问", true);
    return;
  }
  try {
    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => t.stop());
      state.localStream = null;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: true,
    });
    state.localStream = stream;
    el.localPreview.srcObject = stream;
    el.camOverlay.classList.add("hidden");
    updatePublishUi();
    toast("摄像头已开启");
  } catch (err) {
    toast(`无法打开摄像头：${err.message}`, true);
  }
}

function waitIceGatheringComplete(pc, timeoutMs = 800) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

function rtcConfig() {
  // 本机低延时：不依赖 STUN，优先 host 候选
  return { iceServers: [], bundlePolicy: "max-bundle" };
}

function tuneViewerElement() {
  el.player.autoplay = true;
  el.player.playsInline = true;
  el.player.muted = true; // 便于自动播放；需要声音可点页面取消静音
  el.player.disableRemotePlayback = true;
  // 部分浏览器可降低播放缓冲
  try {
    el.player.preload = "auto";
  } catch (_) {
    /* ignore */
  }
}

async function startPublish() {
  if (!state.localStream) {
    toast("请先打开摄像头", true);
    return;
  }
  let whipUrl = state.push?.whip_url || state.pull?.urls?.whip || localMediaUrl("whip");
  if (whipUrl && !whipUrl.includes("/live/") && state.current?.stream_name) {
    whipUrl = localMediaUrl("whip");
  }
  if (!whipUrl) {
    toast("缺少 WHIP 地址，请确认是本地模式", true);
    return;
  }

  const ready = await checkMediaMtx();
  if (!ready) {
    toast("请先启动 MediaMTX：./scripts/start-mediamtx.sh", true);
    return;
  }

  el.startPublishBtn.disabled = true;
  try {
    const pc = new RTCPeerConnection(rtcConfig());
    state.pc = pc;

    state.localStream.getTracks().forEach((track) => {
      pc.addTransceiver(track, { direction: "sendonly", streams: [state.localStream] });
    });
    preferH264(pc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitIceGatheringComplete(pc);

    const res = await fetch(whipUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/sdp",
      },
      body: pc.localDescription.sdp,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`WHIP 推流失败 (${res.status}): ${text.slice(0, 120)}`);
    }

    const answerSdp = await res.text();
    state.whipResource = absolutizeUrl(res.headers.get("Location"), whipUrl);
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });

    state.publishing = true;
    updatePublishUi();

    if (state.selectedId && state.current?.status !== "living") {
      try {
        const live = await api(`/lives/${state.selectedId}/start`, { method: "POST" });
        state.current = live;
        renderDetailMeta(live);
        await loadLives();
      } catch (_) {
        /* ignore */
      }
    }

    toast("已开播（低延时 WHEP）");
    // 尽快拉观众端，不再等 HLS
    state.playTimer = setTimeout(() => playViewer({ retries: 10 }), 200);
  } catch (err) {
    await cleanupPeer();
    updatePublishUi();
    toast(err.message || "开播失败", true);
  }
}

async function cleanupPeer() {
  if (state.whipResource) {
    try {
      await fetch(state.whipResource, { method: "DELETE" });
    } catch (_) {
      /* ignore */
    }
    state.whipResource = null;
  }
  if (state.pc) {
    try {
      state.pc.close();
    } catch (_) {
      /* ignore */
    }
    state.pc = null;
  }
  state.publishing = false;
}

async function stopPublish({ silent = false } = {}) {
  clearTimeout(state.playTimer);
  await cleanupPeer();
  resetPlayer();
  updatePublishUi();

  if (state.selectedId && state.current?.status === "living") {
    try {
      const live = await api(`/lives/${state.selectedId}/stop`, { method: "POST" });
      state.current = live;
      renderDetailMeta(live);
      await loadLives();
    } catch (_) {
      /* ignore */
    }
  }
  if (!silent) toast("已停止直播");
}

function localStreamPath() {
  const name = state.current?.stream_name || state.pull?.stream_name;
  if (!name) return null;
  // 与 MediaMTX / WHIP 保持一致：live/<stream_name>
  if (name.startsWith("live/")) return name;
  return `live/${name}`;
}

function localMediaUrl(kind) {
  const path = localStreamPath();
  if (!path) return null;
  if (kind === "whep") return `http://127.0.0.1:8889/${path}/whep`;
  if (kind === "whip") return `http://127.0.0.1:8889/${path}/whip`;
  if (kind === "hls") return `http://127.0.0.1:8888/${path}/index.m3u8`;
  return null;
}

function absolutizeUrl(maybeRelative, base) {
  if (!maybeRelative) return null;
  try {
    return new URL(maybeRelative, base).href;
  } catch {
    return maybeRelative;
  }
}

async function playWhep() {
  let url = state.pull?.urls?.whep || localMediaUrl("whep");
  if (url && !url.includes("/live/") && state.current?.stream_name) {
    url = localMediaUrl("whep");
  }
  if (!url) throw new Error("暂无 WHEP 地址");

  if (state.viewerPc) {
    try {
      state.viewerPc.close();
    } catch (_) {
      /* ignore */
    }
    state.viewerPc = null;
  }
  if (state.whepResource) {
    fetch(state.whepResource, { method: "DELETE" }).catch(() => {});
    state.whepResource = null;
  }
  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }

  const pc = new RTCPeerConnection(rtcConfig());
  state.viewerPc = pc;
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  tuneViewerElement();
  pc.ontrack = (ev) => {
    el.player.srcObject = ev.streams[0] || new MediaStream([ev.track]);
    el.playerOverlay.classList.add("hidden");
    el.player.play().catch(() => {});
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitIceGatheringComplete(pc);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/sdp" },
    body: pc.localDescription.sdp,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`WHEP 拉流失败 (${res.status}): ${text.slice(0, 120)}`);
  }
  state.whepResource = absolutizeUrl(res.headers.get("Location"), url);
  const answer = await res.text();
  await pc.setRemoteDescription({ type: "answer", sdp: answer });
}

async function playViewer({ retries = 0 } = {}) {
  try {
    await playWhep();
    toast("观众端已连接（低延时 WHEP）");
  } catch (err) {
    if (retries > 0) {
      state.playTimer = setTimeout(() => playViewer({ retries: retries - 1 }), 250);
      return;
    }
    console.warn(err);
    toast(err.message || "观众端连接失败，请点「刷新观众画面」", true);
    el.playerOverlay.classList.remove("hidden");
  }
}

async function copyText(id) {
  const node = document.getElementById(id);
  const text = node?.textContent?.trim();
  if (!text || text === "—") {
    toast("没有可复制的内容", true);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制");
  } catch {
    toast("复制失败，请手动选择", true);
  }
}

el.createForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = new FormData(el.createForm);
  const payload = Object.fromEntries(form.entries());
  Object.keys(payload).forEach((k) => {
    if (!String(payload[k]).trim()) delete payload[k];
  });

  el.createBtn.disabled = true;
  try {
    const live = await api("/lives", { method: "POST", body: JSON.stringify(payload) });
    toast("直播间已创建");
    el.createForm.reset();
    el.createForm.anchor_id.value = "u1001";
    el.createForm.anchor_name.value = "本地主播";
    await loadLives();
    await selectLive(live.id);
  } catch (err) {
    toast(err.message, true);
  } finally {
    el.createBtn.disabled = false;
  }
});

el.refreshBtn.addEventListener("click", () => {
  loadLives().then(() => toast("列表已刷新")).catch((err) => toast(err.message, true));
});

el.statusFilter.addEventListener("change", () => {
  loadLives().catch((err) => toast(err.message, true));
});

el.reloadPushBtn.addEventListener("click", async () => {
  if (!state.selectedId) return;
  try {
    await loadPush(state.selectedId);
    toast("推流信息已刷新");
  } catch (err) {
    toast(err.message, true);
  }
});

el.reloadPullBtn.addEventListener("click", async () => {
  if (!state.selectedId) return;
  try {
    await loadPull(state.selectedId);
    toast("拉流地址已刷新");
  } catch (err) {
    toast(err.message, true);
  }
});

el.openCamBtn.addEventListener("click", openCamera);
el.startPublishBtn.addEventListener("click", startPublish);
el.stopPublishBtn.addEventListener("click", () => stopPublish());
el.playHlsBtn.addEventListener("click", () => playViewer({ retries: 3 }));

el.deleteBtn.addEventListener("click", async () => {
  if (!state.selectedId) return;
  if (!confirm("确认删除该直播？")) return;
  if (state.publishing) await stopPublish({ silent: true });
  try {
    await api(`/lives/${state.selectedId}`, { method: "DELETE" });
    toast("已删除");
    state.selectedId = null;
    state.current = null;
    el.detailBody.classList.add("hidden");
    el.detailEmpty.classList.remove("hidden");
    el.detailHint.textContent = "从列表中选择一场直播。";
    resetPlayer();
    await loadLives();
  } catch (err) {
    toast(err.message, true);
  }
});

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-copy]");
  if (!btn) return;
  copyText(btn.dataset.copy);
});

window.addEventListener("beforeunload", () => {
  if (state.localStream) {
    state.localStream.getTracks().forEach((t) => t.stop());
  }
  if (state.pc) state.pc.close();
});

(async function init() {
  await checkHealth();
  await checkMediaMtx();
  try {
    await loadLives();
  } catch (err) {
    toast(err.message, true);
  }
})();
