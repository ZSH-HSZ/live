from flask import Blueprint, request

from app.services import camera_service
from app.services.camera_service import CameraPushError
from app.services.live_service import LiveService, LiveServiceError
from app.utils.response import error, success

api_bp = Blueprint("api", __name__)
live_service = LiveService()


def _handle_service_error(exc: LiveServiceError):
    http_map = {404: 404, 409: 409}
    return error(exc.message, code=exc.code, http_status=http_map.get(exc.code, 400))


@api_bp.post("/lives")
def create_live():
    """创建直播间。"""
    payload = request.get_json(silent=True) or {}
    try:
        room = live_service.create_live(payload)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(), message="创建成功"), 201


@api_bp.get("/lives")
def list_lives():
    """直播列表（支持状态、主播、关键词、分页）。"""
    status = request.args.get("status")
    anchor_id = request.args.get("anchor_id")
    keyword = request.args.get("keyword")
    page = request.args.get("page", 1, type=int)
    page_size = request.args.get("page_size", 20, type=int)
    data = live_service.list_lives(
        status=status,
        anchor_id=anchor_id,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return success(data)


@api_bp.get("/lives/<int:live_id>")
def get_live(live_id: int):
    """直播详情。"""
    try:
        room = live_service.get_live(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(include_stream=True))


@api_bp.delete("/lives/<int:live_id>")
def delete_live(live_id: int):
    """删除直播。"""
    try:
        live_service.delete_live(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(message="删除成功")


@api_bp.get("/lives/<int:live_id>/push-url")
def get_push_url(live_id: int):
    """生成推流地址（含 OBS 服务器地址与串流密钥）。"""
    try:
        data = live_service.get_push_url(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(data)


@api_bp.get("/lives/<int:live_id>/pull-urls")
def get_pull_urls(live_id: int):
    """获取多协议拉流地址（RTMP / FLV / HLS / WebRTC）。"""
    try:
        data = live_service.get_pull_urls(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(data)


@api_bp.put("/lives/<int:live_id>/status")
def update_status(live_id: int):
    """直播状态控制：idle / living / paused / ended。"""
    payload = request.get_json(silent=True) or {}
    status = payload.get("status")
    if not status:
        return error("status 不能为空")
    try:
        room = live_service.update_status(live_id, status)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(), message="状态更新成功")


@api_bp.post("/lives/<int:live_id>/start")
def start_live(live_id: int):
    """开始直播。"""
    try:
        room = live_service.start_live(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(), message="已开播")


@api_bp.post("/lives/<int:live_id>/pause")
def pause_live(live_id: int):
    """暂停直播。"""
    try:
        room = live_service.pause_live(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(), message="已暂停")


@api_bp.post("/lives/<int:live_id>/stop")
def stop_live(live_id: int):
    """结束直播。"""
    try:
        room = live_service.stop_live(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(), message="已结束")


@api_bp.get("/cameras")
def list_cameras():
    """列出本机摄像头（调用 push_camera_whip.py --list-devices）。"""
    try:
        devices = camera_service.list_devices()
    except CameraPushError as exc:
        return error(exc.message)
    return success({"devices": devices})


@api_bp.post("/lives/<int:live_id>/push/start")
def start_camera_push(live_id: int):
    """服务端用 Python 脚本推流：--whip-url 当前直播地址 --device 所选摄像头。"""
    payload = request.get_json(silent=True) or {}
    device = payload.get("device")
    try:
        data = camera_service.start_push(live_id, device)
        live_service.start_live(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    except CameraPushError as exc:
        return error(exc.message)
    return success(data, message="已开始推流")


@api_bp.post("/lives/<int:live_id>/push/stop")
def stop_camera_push(live_id: int):
    """停止服务端 Python 推流进程。"""
    data = camera_service.stop_push(live_id)
    try:
        live_service.stop_live(live_id)
    except LiveServiceError:
        pass
    return success(data, message="已停止推流")


@api_bp.get("/lives/<int:live_id>/push/state")
def camera_push_state(live_id: int):
    """查询该直播是否正在服务端推流。"""
    return success({"live_id": live_id, "pushing": camera_service.is_pushing(live_id)})


@api_bp.get("/lives/<int:live_id>/replay")
def get_replay(live_id: int):
    """获取直播回放。"""
    try:
        data = live_service.get_replay(live_id)
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(data)


@api_bp.put("/lives/<int:live_id>/replay")
def set_replay(live_id: int):
    """设置/更新直播回放地址。"""
    payload = request.get_json(silent=True) or {}
    try:
        room = live_service.set_replay(
            live_id,
            replay_url=payload.get("replay_url"),
            replay_duration=payload.get("replay_duration"),
        )
    except LiveServiceError as exc:
        return _handle_service_error(exc)
    return success(room.to_dict(), message="回放已更新")
