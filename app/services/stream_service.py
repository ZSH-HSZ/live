"""推拉流地址生成服务。

支持两种模式：
- local: 本机 MediaMTX（默认，适合本地 Demo）
- cdn: 云厂商风格地址 + txSecret 鉴权
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

from flask import current_app


def _hex_expire(expire_at: datetime) -> str:
    return format(int(expire_at.timestamp()), "x")


def _make_auth(stream_name: str, expire_at: datetime, key: str) -> dict[str, str]:
    tx_time = _hex_expire(expire_at)
    raw = f"{key}{stream_name}{tx_time}"
    tx_secret = hashlib.md5(raw.encode("utf-8")).hexdigest()
    return {"txSecret": tx_secret, "txTime": tx_time}


def _append_query(base_url: str, params: dict[str, str]) -> str:
    if not params:
        return base_url
    query = urlencode(params)
    sep = "&" if "?" in base_url else "?"
    return f"{base_url}{sep}{query}"


class StreamService:
    """负责推流 / 拉流地址生成与管理。"""

    def __init__(self):
        self.mode = current_app.config.get("STREAM_MODE", "local")
        self.app_name = current_app.config["APP_NAME"]
        self.auth_key = current_app.config["STREAM_AUTH_KEY"]
        self.auth_enabled = current_app.config.get("STREAM_AUTH_ENABLED", False)
        self.push_expire: timedelta = current_app.config["PUSH_URL_EXPIRE"]
        self.pull_expire: timedelta = current_app.config["PULL_URL_EXPIRE"]

        # local
        self.push_host = current_app.config.get("PUSH_HOST", "127.0.0.1:1935")
        self.pull_host = current_app.config.get("PULL_HOST", "127.0.0.1")
        self.hls_port = current_app.config.get("HLS_PORT", 8888)
        self.webrtc_port = current_app.config.get("WEBRTC_PORT", 8889)
        self.rtsp_port = current_app.config.get("RTSP_PORT", 8554)

        # cdn
        self.push_domain = current_app.config["PUSH_DOMAIN"]
        self.pull_domain = current_app.config["PULL_DOMAIN"]

    def _auth_params(self, stream_name: str, expire: timedelta) -> tuple[dict[str, str], str | None]:
        if not self.auth_enabled:
            return {}, None
        expire_at = datetime.now(timezone.utc) + expire
        return _make_auth(stream_name, expire_at, self.auth_key), expire_at.isoformat()

    def generate_push_url(self, stream_name: str, expire: timedelta | None = None) -> dict[str, Any]:
        expire = expire or self.push_expire
        if self.mode == "local":
            return self._local_push(stream_name)
        return self._cdn_push(stream_name, expire)

    def generate_pull_urls(self, stream_name: str, expire: timedelta | None = None) -> dict[str, Any]:
        expire = expire or self.pull_expire
        if self.mode == "local":
            return self._local_pull(stream_name)
        return self._cdn_pull(stream_name, expire)

    def _local_push(self, stream_name: str) -> dict[str, Any]:
        # OBS: 服务器填 rtmp://127.0.0.1:1935/live ，串流密钥填 stream_name
        path = f"{self.app_name}/{stream_name}"
        rtmp_server = f"rtmp://{self.push_host}/{self.app_name}"
        full_url = f"{rtmp_server}/{stream_name}"
        whip_url = f"http://{self.pull_host}:{self.webrtc_port}/{path}/whip"
        return {
            "mode": "local",
            "protocol": "rtmp",
            "rtmp_server": rtmp_server,
            "stream_key": stream_name,
            "push_url": full_url,
            "whip_url": whip_url,
            "expire_at": None,
            "auth": {},
            "hint": "推荐：页面「摄像头开播」。也可 OBS 推 RTMP，或 docker compose up -d 启动 MediaMTX",
        }

    def _local_pull(self, stream_name: str) -> dict[str, Any]:
        # MediaMTX path 必须与 WHIP/RTMP 一致：live/{stream_name}
        path = f"{self.app_name}/{stream_name}"
        host = self.pull_host
        urls = {
            "whep": f"http://{host}:{self.webrtc_port}/{path}/whep",
            "hls": f"http://{host}:{self.hls_port}/{path}/index.m3u8",
            "rtmp": f"rtmp://{self.push_host}/{path}",
            "rtsp": f"rtsp://{host}:{self.rtsp_port}/{path}",
            "webrtc": f"http://{host}:{self.webrtc_port}/{path}",
            "whip": f"http://{host}:{self.webrtc_port}/{path}/whip",
        }
        return {
            "mode": "local",
            "stream_name": stream_name,
            "path": path,
            "urls": urls,
            "expire_at": None,
            "auth": {},
            "hint": "低延时模式：观众端用 WHEP（WebRTC），端到端通常亚秒级",
        }

    def _cdn_push(self, stream_name: str, expire: timedelta) -> dict[str, Any]:
        auth, expire_at = self._auth_params(stream_name, expire)
        rtmp_server = f"rtmp://{self.push_domain}/{self.app_name}/"
        stream_key = f"{stream_name}?{urlencode(auth)}" if auth else stream_name
        full_url = _append_query(
            f"rtmp://{self.push_domain}/{self.app_name}/{stream_name}",
            auth,
        )
        return {
            "mode": "cdn",
            "protocol": "rtmp",
            "rtmp_server": rtmp_server,
            "stream_key": stream_key,
            "push_url": full_url,
            "expire_at": expire_at,
            "auth": auth,
        }

    def _cdn_pull(self, stream_name: str, expire: timedelta) -> dict[str, Any]:
        auth, expire_at = self._auth_params(stream_name, expire)
        base = f"{self.pull_domain}/{self.app_name}/{stream_name}"
        urls = {
            "rtmp": _append_query(f"rtmp://{base}", auth),
            "flv": _append_query(f"https://{base}.flv", auth),
            "hls": _append_query(f"https://{base}.m3u8", auth),
            "webrtc": _append_query(f"webrtc://{base}", auth),
        }
        return {
            "mode": "cdn",
            "stream_name": stream_name,
            "urls": urls,
            "expire_at": expire_at,
            "auth": auth,
        }
