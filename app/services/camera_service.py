"""调用 scripts/push_camera_whip.py 在服务端用 Python 推流摄像头。

- list_devices(): 运行 `--list-devices` 拿到本机摄像头列表
- start_push(): 运行 `--whip-url ... --device ...` 后台推流
- stop_push(): 结束对应直播的推流进程
"""

from __future__ import annotations

import re
import subprocess
import sys
import threading
import time
from pathlib import Path

from app.services.live_service import LiveService
from app.services.stream_service import StreamService

# 项目根目录：app/services/camera_service.py -> parents[2]
PROJECT_ROOT = Path(__file__).resolve().parents[2]
SCRIPT_PATH = PROJECT_ROOT / "scripts" / "push_camera_whip.py"
LOG_DIR = PROJECT_ROOT / "logs"

_DEVICE_LINE = re.compile(r"\[(\d+)\]\s+(.+?)\s*$")

# live_id -> Popen（开发环境单进程，用模块级字典即可）
_processes: dict[int, subprocess.Popen] = {}
_lock = threading.Lock()


class CameraPushError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def _script_missing() -> None:
    if not SCRIPT_PATH.exists():
        raise CameraPushError(f"未找到推流脚本: {SCRIPT_PATH}")


def list_devices() -> list[dict[str, str]]:
    """运行脚本 --list-devices，解析出视频设备 [{index, name}]。"""
    _script_missing()
    try:
        proc = subprocess.run(
            [sys.executable, str(SCRIPT_PATH), "--list-devices"],
            capture_output=True,
            text=True,
            cwd=str(PROJECT_ROOT),
            timeout=30,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise CameraPushError("枚举摄像头超时") from exc

    text = (proc.stdout or "") + "\n" + (proc.stderr or "")
    devices: list[dict[str, str]] = []
    section: str | None = None
    for line in text.splitlines():
        if "视频设备" in line:
            section = "video"
            continue
        if "音频设备" in line:
            section = "audio"
            continue
        if section != "video":
            continue
        m = _DEVICE_LINE.search(line)
        if m:
            devices.append({"index": m.group(1), "name": m.group(2).strip()})

    if not devices:
        hint = (proc.stderr or proc.stdout or "").strip().splitlines()
        detail = hint[-1] if hint else "未检测到摄像头，请确认已安装 ffmpeg 并授予摄像头权限"
        raise CameraPushError(detail)
    return devices


def _resolve_whip_url(live_id: int) -> tuple[str, str]:
    """返回 (whip_url, stream_name)。"""
    room = LiveService().get_live(live_id)
    stream = StreamService().generate_push_url(room.stream_name)
    whip_url = stream.get("whip_url")
    if not whip_url:
        raise CameraPushError("当前推流模式无 WHIP 地址（仅本地 MediaMTX 模式支持脚本推流）")
    return whip_url, room.stream_name


def is_pushing(live_id: int) -> bool:
    with _lock:
        proc = _processes.get(live_id)
        if proc is None:
            return False
        if proc.poll() is None:
            return True
        _processes.pop(live_id, None)
        return False


def start_push(live_id: int, device: str) -> dict:
    """启动服务端 Python 推流：等价于命令行 --whip-url ... --device ...。"""
    _script_missing()
    device = (device or "").strip()
    if not device:
        raise CameraPushError("device 不能为空")

    whip_url, stream_name = _resolve_whip_url(live_id)

    with _lock:
        existing = _processes.get(live_id)
        if existing and existing.poll() is None:
            raise CameraPushError("该直播已在推流中")

        LOG_DIR.mkdir(exist_ok=True)
        log_path = LOG_DIR / f"push_{live_id}.log"
        log_file = open(log_path, "w", encoding="utf-8")  # noqa: SIM115
        cmd = [
            sys.executable,
            str(SCRIPT_PATH),
            "--whip-url",
            whip_url,
            "--device",
            device,
        ]
        proc = subprocess.Popen(
            cmd,
            cwd=str(PROJECT_ROOT),
            stdout=log_file,
            stderr=subprocess.STDOUT,
        )
        _processes[live_id] = proc

    # 稍等片刻，捕获早期失败（摄像头被占用 / MediaMTX 未启动等）
    time.sleep(1.5)
    if proc.poll() is not None:
        _processes.pop(live_id, None)
        tail = _read_log_tail(live_id)
        raise CameraPushError(f"推流启动失败：{tail}")

    return {
        "live_id": live_id,
        "stream_name": stream_name,
        "whip_url": whip_url,
        "device": device,
        "pid": proc.pid,
        "pushing": True,
    }


def stop_push(live_id: int) -> dict:
    with _lock:
        proc = _processes.pop(live_id, None)

    if proc is None or proc.poll() is not None:
        return {"live_id": live_id, "pushing": False, "stopped": False}

    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)
    return {"live_id": live_id, "pushing": False, "stopped": True}


def _read_log_tail(live_id: int, lines: int = 5) -> str:
    log_path = LOG_DIR / f"push_{live_id}.log"
    try:
        content = log_path.read_text(encoding="utf-8").strip().splitlines()
    except OSError:
        return "无日志"
    return " | ".join(content[-lines:]) or "无输出"
