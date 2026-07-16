"""直播业务服务。"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from app.extensions import db
from app.models.live import LiveRoom, LiveStatus
from app.services.stream_service import StreamService


ALLOWED_TRANSITIONS = {
    LiveStatus.IDLE: {LiveStatus.LIVING, LiveStatus.ENDED},
    LiveStatus.LIVING: {LiveStatus.PAUSED, LiveStatus.ENDED},
    LiveStatus.PAUSED: {LiveStatus.LIVING, LiveStatus.ENDED},
    LiveStatus.ENDED: set(),
}


class LiveServiceError(Exception):
    def __init__(self, message: str, code: int = 1):
        super().__init__(message)
        self.message = message
        self.code = code


def _utcnow():
    return datetime.now(timezone.utc)


def _gen_stream_name(anchor_id: str) -> str:
    short = uuid.uuid4().hex[:10]
    return f"{anchor_id}_{short}"


class LiveService:
    def create_live(self, payload: dict) -> LiveRoom:
        title = (payload.get("title") or "").strip()
        anchor_id = (payload.get("anchor_id") or "").strip()
        if not title:
            raise LiveServiceError("title 不能为空")
        if not anchor_id:
            raise LiveServiceError("anchor_id 不能为空")

        stream_name = (payload.get("stream_name") or "").strip() or _gen_stream_name(anchor_id)

        exists = LiveRoom.query.filter_by(stream_name=stream_name).first()
        if exists:
            raise LiveServiceError("stream_name 已存在", code=409)

        room = LiveRoom(
            title=title,
            cover_url=payload.get("cover_url"),
            description=payload.get("description"),
            anchor_id=anchor_id,
            anchor_name=payload.get("anchor_name"),
            stream_name=stream_name,
            status=LiveStatus.IDLE.value,
        )
        db.session.add(room)
        db.session.commit()
        return room

    def get_live(self, live_id: int) -> LiveRoom:
        room = LiveRoom.query.get(live_id)
        if not room:
            raise LiveServiceError("直播不存在", code=404)
        return room

    def list_lives(
        self,
        *,
        status: str | None = None,
        anchor_id: str | None = None,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> dict:
        page = max(page, 1)
        page_size = min(max(page_size, 1), 100)

        query = LiveRoom.query
        if status:
            query = query.filter(LiveRoom.status == status)
        if anchor_id:
            query = query.filter(LiveRoom.anchor_id == anchor_id)
        if keyword:
            like = f"%{keyword}%"
            query = query.filter(LiveRoom.title.ilike(like))

        total = query.count()
        items = (
            query.order_by(LiveRoom.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
            .all()
        )
        return {
            "list": [item.to_dict() for item in items],
            "pagination": {
                "page": page,
                "page_size": page_size,
                "total": total,
                "total_pages": (total + page_size - 1) // page_size if page_size else 0,
            },
        }

    def update_status(self, live_id: int, target_status: str) -> LiveRoom:
        try:
            target = LiveStatus(target_status)
        except ValueError as exc:
            raise LiveServiceError(
                f"非法状态: {target_status}，可选: {[s.value for s in LiveStatus]}"
            ) from exc

        room = self.get_live(live_id)
        current = LiveStatus(room.status)
        if target == current:
            return room

        allowed = ALLOWED_TRANSITIONS.get(current, set())
        if target not in allowed:
            raise LiveServiceError(f"不允许从 {current.value} 变更为 {target.value}")

        now = _utcnow()
        room.status = target.value
        if target == LiveStatus.LIVING and not room.started_at:
            room.started_at = now
        if target == LiveStatus.ENDED:
            room.ended_at = now
        db.session.commit()
        return room

    def start_live(self, live_id: int) -> LiveRoom:
        return self.update_status(live_id, LiveStatus.LIVING.value)

    def pause_live(self, live_id: int) -> LiveRoom:
        return self.update_status(live_id, LiveStatus.PAUSED.value)

    def stop_live(self, live_id: int) -> LiveRoom:
        return self.update_status(live_id, LiveStatus.ENDED.value)

    def get_push_url(self, live_id: int) -> dict:
        room = self.get_live(live_id)
        if room.status == LiveStatus.ENDED.value:
            raise LiveServiceError("直播已结束，无法生成推流地址")
        stream = StreamService().generate_push_url(room.stream_name)
        return {
            "live_id": room.id,
            "stream_name": room.stream_name,
            **stream,
        }

    def get_pull_urls(self, live_id: int) -> dict:
        room = self.get_live(live_id)
        stream = StreamService().generate_pull_urls(room.stream_name)
        return {
            "live_id": room.id,
            "status": room.status,
            **stream,
        }

    def set_replay(self, live_id: int, replay_url: str, replay_duration: int | None = None) -> LiveRoom:
        room = self.get_live(live_id)
        if not replay_url or not str(replay_url).strip():
            raise LiveServiceError("replay_url 不能为空")
        if room.status != LiveStatus.ENDED.value:
            raise LiveServiceError("仅已结束的直播可设置回放")

        room.replay_url = replay_url.strip()
        if replay_duration is not None:
            if replay_duration < 0:
                raise LiveServiceError("replay_duration 不能为负数")
            room.replay_duration = replay_duration
        db.session.commit()
        return room

    def get_replay(self, live_id: int) -> dict:
        room = self.get_live(live_id)
        if not room.replay_url:
            raise LiveServiceError("暂无回放", code=404)
        return {
            "live_id": room.id,
            "title": room.title,
            "replay_url": room.replay_url,
            "replay_duration": room.replay_duration,
            "ended_at": room.ended_at.isoformat() if room.ended_at else None,
        }

    def delete_live(self, live_id: int) -> None:
        room = self.get_live(live_id)
        if room.status == LiveStatus.LIVING.value:
            raise LiveServiceError("直播中不可删除，请先结束直播")
        db.session.delete(room)
        db.session.commit()
