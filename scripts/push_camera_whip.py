#!/usr/bin/env python3
"""用 aiortc 从摄像头推 WHIP 到本机 MediaMTX（与 Web 端同一套协议）。

用法示例：
  pip install -r requirements-whip.txt

  # 列出本机摄像头 / 麦克风
  python scripts/push_camera_whip.py --list-devices

  # 交互选择摄像头后推流
  python scripts/push_camera_whip.py --stream-name u1001_xxxxxxxxxx

  # 或直接指定设备序号 / 名称
  python scripts/push_camera_whip.py --stream-name u1001_xxx --device 1
  python scripts/push_camera_whip.py --whip-url 'http://127.0.0.1:8889/live/.../whip' --device 'FaceTime'

Ctrl+C 停止推流。
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import platform
import re
import shutil
import subprocess
import sys
from urllib.parse import urljoin

import aiohttp
import av
from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription
from aiortc.contrib.media import MediaPlayer

logger = logging.getLogger("whip-push")

DEFAULT_WIDTH = 1280
DEFAULT_HEIGHT = 720
DEFAULT_FPS = 30


def _run_ffmpeg_list_devices() -> str:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("未找到 ffmpeg，无法枚举设备。可 brew install ffmpeg，或手动传 --device 序号")

    system = platform.system()
    if system == "Darwin":
        cmd = [ffmpeg, "-f", "avfoundation", "-list_devices", "true", "-i", ""]
    elif system == "Windows":
        cmd = [ffmpeg, "-f", "dshow", "-list_devices", "true", "-i", "dummy"]
    else:
        raise RuntimeError("Linux 请用 --device /dev/videoN，或 ls /dev/video*")

    # ffmpeg 把设备列表打到 stderr，且退出码通常非 0
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    return (proc.stderr or "") + (proc.stdout or "")


def list_avfoundation_devices() -> tuple[list[tuple[str, str]], list[tuple[str, str]]]:
    """返回 (video_devices, audio_devices)，每项为 (index, name)。"""
    text = _run_ffmpeg_list_devices()
    videos: list[tuple[str, str]] = []
    audios: list[tuple[str, str]] = []
    section: str | None = None
    pattern = re.compile(r"\[(\d+)\]\s+(.+)$")

    for line in text.splitlines():
        if "AVFoundation video devices" in line or "DirectShow video devices" in line:
            section = "video"
            continue
        if "AVFoundation audio devices" in line or "DirectShow audio devices" in line:
            section = "audio"
            continue
        m = pattern.search(line)
        if not m or section is None:
            continue
        idx, name = m.group(1), m.group(2).strip()
        if section == "video":
            videos.append((idx, name))
        else:
            audios.append((idx, name))
    return videos, audios


def list_linux_video_devices() -> list[tuple[str, str]]:
    from pathlib import Path

    devices: list[tuple[str, str]] = []
    for path in sorted(Path("/dev").glob("video*")):
        devices.append((str(path), str(path)))
    return devices


def print_devices() -> None:
    system = platform.system()
    print("=== 视频设备 ===")
    if system == "Linux":
        videos = list_linux_video_devices()
        if not videos:
            print("  (未找到 /dev/video*)")
        for idx, name in videos:
            print(f"  [{idx}] {name}")
        return

    videos, audios = list_avfoundation_devices()
    if not videos:
        print("  (未找到视频设备)")
    for idx, name in videos:
        print(f"  [{idx}] {name}")
    print("=== 音频设备 ===")
    if not audios:
        print("  (未找到音频设备)")
    for idx, name in audios:
        print(f"  [{idx}] {name}")


def pick_device(
    devices: list[tuple[str, str]],
    *,
    kind: str,
    specified: str | None,
) -> str:
    """specified 可以是序号或名称子串；未指定则交互选择。"""
    if not devices:
        raise RuntimeError(f"没有可用的{kind}设备")

    if specified is not None:
        # 精确匹配序号
        for idx, name in devices:
            if specified == idx:
                logger.info("使用%s: [%s] %s", kind, idx, name)
                return idx
        # 名称包含匹配
        matches = [(i, n) for i, n in devices if specified.lower() in n.lower()]
        if len(matches) == 1:
            idx, name = matches[0]
            logger.info("使用%s: [%s] %s", kind, idx, name)
            return idx
        if len(matches) > 1:
            print(f"「{specified}」匹配到多个{kind}设备：")
            for i, n in matches:
                print(f"  [{i}] {n}")
            raise SystemExit(f"请用更精确的 --{kind}-device 序号")
        # 允许直接传名称（avfoundation 也支持按名打开）
        logger.info("使用%s名称: %s", kind, specified)
        return specified

    print(f"请选择{kind}设备：")
    for idx, name in devices:
        print(f"  [{idx}] {name}")
    while True:
        raw = input(f"输入序号 [默认 {devices[0][0]}]: ").strip()
        if not raw:
            idx, name = devices[0]
            logger.info("使用%s: [%s] %s", kind, idx, name)
            return idx
        for idx, name in devices:
            if raw == idx:
                logger.info("使用%s: [%s] %s", kind, idx, name)
                return idx
        print("无效序号，请重试")


def resolve_devices(args: argparse.Namespace) -> tuple[str, str | None]:
    """返回 (video_device, audio_device|None)。"""
    system = platform.system()

    if system == "Linux":
        videos = list_linux_video_devices()
        if args.device is not None:
            return args.device, None
        if not videos:
            return "/dev/video0", None
        return pick_device(videos, kind="视频", specified=None), None

    videos, audios = list_avfoundation_devices()
    # 未传 --device 时交互选择；传了则按序号/名称解析
    video = pick_device(videos, kind="视频", specified=args.device)

    audio: str | None = None
    if args.audio:
        audio = pick_device(audios, kind="音频", specified=args.audio_device)
    return video, audio


def is_screen_capture(name: str | None) -> bool:
    return bool(name and "capture screen" in name.lower())


def video_device_name(device: str, videos: list[tuple[str, str]]) -> str | None:
    for idx, name in videos:
        if device == idx:
            return name
    for _, name in videos:
        if device == name:
            return name
    return device if not device.isdigit() else None


def _screen_index_from_name(name: str) -> int:
    m = re.search(r"capture screen\s*(\d+)", name, re.I)
    return int(m.group(1)) if m else 0


def _mac_display_resolutions() -> list[tuple[int, int]]:
    if platform.system() != "Darwin":
        return []
    try:
        proc = subprocess.run(
            ["system_profiler", "SPDisplaysDataType"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        text = proc.stdout or ""
    except (OSError, subprocess.TimeoutExpired):
        return []
    return [
        (int(m.group(1)), int(m.group(2)))
        for m in re.finditer(r"Resolution:\s*(\d+)\s*x\s*(\d+)", text)
    ]


def probe_native_resolution(
    device: str,
    *,
    audio_device: str | None = None,
    timeout_sec: float = 10.0,
) -> tuple[int, int] | None:
    """打开设备读取真实输出分辨率，不写死宽高。"""
    system = platform.system()
    options: dict[str, str] = {}
    timeout_us = int(timeout_sec * 1_000_000)

    try:
        if system == "Darwin":
            audio = audio_device if audio_device is not None else "none"
            source = f"{device}:{audio}"
            fmt = "avfoundation"
        elif system == "Linux":
            source = device if device.startswith("/") else f"/dev/video{device}"
            fmt = "v4l2"
        elif system == "Windows":
            source = device if device.lower().startswith("video=") else f"video={device}"
            fmt = "dshow"
        else:
            return None

        container = av.open(
            source,
            format=fmt,
            mode="r",
            options=options,
            timeout=timeout_us,
        )
        try:
            for stream in container.streams:
                if stream.type != "video":
                    continue
                w = stream.codec_context.width
                h = stream.codec_context.height
                if w > 0 and h > 0:
                    return w, h
        finally:
            container.close()
    except Exception as exc:  # noqa: BLE001
        logger.debug("探测设备原生分辨率失败 [%s]: %s", device, exc)
    return None


def resolve_capture_dimensions(
    device: str,
    device_name: str | None,
    width: int,
    height: int,
    *,
    using_default_size: bool,
    audio_device: str | None = None,
) -> tuple[int, int]:
    """默认分辨率时优先探测设备真实输出，避免写死或缩放导致发糊。"""
    if not using_default_size:
        logger.info("使用手动分辨率: %dx%d", width, height)
        return width, height

    probed = probe_native_resolution(device, audio_device=audio_device)
    if probed:
        w, h = probed
        label = device_name or device
        logger.info("设备原生分辨率: %dx%d（%s）", w, h, label)
        return w, h

    name = device_name or ""
    if is_screen_capture(name):
        displays = _mac_display_resolutions()
        idx = _screen_index_from_name(name)
        if displays:
            w, h = displays[min(idx, len(displays) - 1)]
            logger.info("屏幕采集回退分辨率（system_profiler）: %dx%d（%s）", w, h, name)
            return w, h

    logger.warning("无法探测设备分辨率，使用默认 %dx%d", width, height)
    return width, height


def build_camera_player(
    *,
    device: str,
    audio_device: str | None,
    width: int,
    height: int,
    fps: int,
) -> MediaPlayer:
    """按系统打开摄像头（底层走 PyAV，不是 ffmpeg 命令行）。"""
    size = f"{width}x{height}"
    system = platform.system()

    if system == "Darwin":
        audio = audio_device if audio_device is not None else "none"
        source = f"{device}:{audio}"
        return MediaPlayer(
            source,
            format="avfoundation",
            options={"framerate": str(fps), "video_size": size},
        )
    if system == "Linux":
        return MediaPlayer(
            device if device.startswith("/") else f"/dev/video{device}",
            format="v4l2",
            options={"framerate": str(fps), "video_size": size},
        )
    if system == "Windows":
        name = device if device.lower().startswith("video=") else f"video={device}"
        return MediaPlayer(
            name,
            format="dshow",
            options={"framerate": str(fps), "video_size": size},
        )
    raise RuntimeError(f"暂不支持的系统: {system}")


async def wait_ice_gathering(pc: RTCPeerConnection, timeout: float = 2.0) -> None:
    if pc.iceGatheringState == "complete":
        return
    done = asyncio.Event()

    @pc.on("icegatheringstatechange")
    def _on_ice_gathering_state_change() -> None:
        if pc.iceGatheringState == "complete":
            done.set()

    try:
        await asyncio.wait_for(done.wait(), timeout=timeout)
    except asyncio.TimeoutError:
        logger.warning("ICE gathering 超时，继续用当前候选推流")


async def whip_publish(whip_url: str, player: MediaPlayer) -> None:
    # 与前端一致：本机 Demo 不走 STUN
    pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    resource_url: str | None = None

    @pc.on("connectionstatechange")
    async def on_connectionstatechange() -> None:
        logger.info("PeerConnection 状态: %s", pc.connectionState)
        if pc.connectionState in {"failed", "closed"}:
            logger.warning("连接已结束: %s", pc.connectionState)

    if player.video:
        pc.addTrack(player.video)
    else:
        raise RuntimeError("未能打开视频轨道，请检查摄像头权限 / --device")

    if player.audio:
        pc.addTrack(player.audio)

    offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await wait_ice_gathering(pc)

    assert pc.localDescription is not None
    logger.info("POST WHIP: %s", whip_url)

    session = aiohttp.ClientSession()
    try:
        async with session.post(
            whip_url,
            data=pc.localDescription.sdp,
            headers={"Content-Type": "application/sdp"},
        ) as resp:
            body = await resp.text()
            if resp.status not in (200, 201):
                raise RuntimeError(f"WHIP 失败 ({resp.status}): {body[:300]}")

            location = resp.headers.get("Location")
            if location:
                resource_url = urljoin(whip_url, location)
                logger.info("WHIP resource: %s", resource_url)

            await pc.setRemoteDescription(
                RTCSessionDescription(sdp=body, type="answer")
            )

        logger.info("推流中… 在页面刷新观众画面（WHEP）即可观看。Ctrl+C 停止。")
        await asyncio.Future()  # 一直推，直到取消
    except aiohttp.ClientConnectorError as exc:
        raise RuntimeError(
            f"无法连接 MediaMTX ({whip_url})。请先运行: sh scripts/start-mediamtx.sh\n原因: {exc}"
        ) from exc
    finally:
        if resource_url:
            try:
                async with session.delete(resource_url) as resp:
                    logger.info("已 DELETE WHIP resource (%s)", resp.status)
            except Exception as exc:  # noqa: BLE001
                logger.warning("删除 WHIP resource 失败: %s", exc)
        await session.close()
        await pc.close()
        if player.video:
            player.video.stop()
        if player.audio:
            player.audio.stop()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="aiortc WHIP 摄像头推流 → MediaMTX")
    parser.add_argument(
        "--list-devices",
        action="store_true",
        help="列出本机摄像头/麦克风后退出",
    )
    parser.add_argument(
        "--whip-url",
        help="完整 WHIP 地址，例如 http://127.0.0.1:8889/live/<stream_name>/whip",
    )
    parser.add_argument(
        "--stream-name",
        help="直播间 stream_name；未传 --whip-url 时拼成本机地址",
    )
    parser.add_argument("--host", default="127.0.0.1", help="MediaMTX WebRTC 主机")
    parser.add_argument("--webrtc-port", type=int, default=8889)
    parser.add_argument("--app", default="live", help="应用名，默认 live")
    parser.add_argument(
        "--device",
        default=None,
        help="视频设备序号或名称；省略则交互选择（例如 0 / 1 / FaceTime）",
    )
    parser.add_argument(
        "--audio-device",
        default=None,
        help="音频设备序号或名称；配合 --audio，省略则交互选择",
    )
    parser.add_argument("--width", type=int, default=DEFAULT_WIDTH)
    parser.add_argument("--height", type=int, default=DEFAULT_HEIGHT)
    parser.add_argument("--fps", type=int, default=DEFAULT_FPS)
    parser.add_argument("--audio", action="store_true", help="同时推麦克风（默认仅视频）")
    parser.add_argument("-v", "--verbose", action="store_true")
    return parser.parse_args()


def resolve_whip_url(args: argparse.Namespace) -> str:
    if args.whip_url:
        return args.whip_url.rstrip("/")
    if not args.stream_name:
        raise SystemExit("请提供 --whip-url 或 --stream-name（或先 --list-devices）")
    return (
        f"http://{args.host}:{args.webrtc_port}/"
        f"{args.app}/{args.stream_name}/whip"
    )


def main() -> None:
    args = parse_args()
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )

    if args.list_devices:
        try:
            print_devices()
        except Exception as exc:  # noqa: BLE001
            logger.error("%s", exc)
            sys.exit(1)
        return

    whip_url = resolve_whip_url(args)
    logger.info("目标: %s", whip_url)

    try:
        video_device, audio_device = resolve_devices(args)
        videos: list[tuple[str, str]] = []
        if platform.system() != "Linux":
            videos, _ = list_avfoundation_devices()
        device_name = video_device_name(video_device, videos)
        using_default_size = args.width == DEFAULT_WIDTH and args.height == DEFAULT_HEIGHT
        width, height = resolve_capture_dimensions(
            video_device,
            device_name,
            args.width,
            args.height,
            using_default_size=using_default_size,
            audio_device=audio_device,
        )
        player = build_camera_player(
            device=video_device,
            audio_device=audio_device,
            width=width,
            height=height,
            fps=args.fps,
        )
    except Exception as exc:  # noqa: BLE001
        logger.error("打开摄像头失败: %s", exc)
        logger.error("可先运行: python scripts/push_camera_whip.py --list-devices")
        sys.exit(1)

    try:
        asyncio.run(whip_publish(whip_url, player))
    except KeyboardInterrupt:
        logger.info("已停止")
    except Exception as exc:  # noqa: BLE001
        logger.error("%s", exc)
        sys.exit(1)


if __name__ == "__main__":
    main()
