from datetime import datetime, timezone
from enum import Enum

from app.extensions import db


def utcnow():
    return datetime.now(timezone.utc)


class LiveStatus(str, Enum):
    IDLE = "idle"  # 未开播
    LIVING = "living"  # 直播中
    PAUSED = "paused"  # 暂停
    ENDED = "ended"  # 已结束


class LiveRoom(db.Model):
    __tablename__ = "live_rooms"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(128), nullable=False)
    cover_url = db.Column(db.String(512), nullable=True)
    description = db.Column(db.Text, nullable=True)
    anchor_id = db.Column(db.String(64), nullable=False, index=True)
    anchor_name = db.Column(db.String(64), nullable=True)

    # 流名称，用于拼推拉流地址
    stream_name = db.Column(db.String(128), nullable=False, unique=True, index=True)
    status = db.Column(db.String(16), nullable=False, default=LiveStatus.IDLE.value, index=True)

    # 回放相关
    replay_url = db.Column(db.String(512), nullable=True)
    replay_duration = db.Column(db.Integer, nullable=True)  # 秒

    started_at = db.Column(db.DateTime, nullable=True)
    ended_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    def to_dict(self, include_stream: bool = False) -> dict:
        data = {
            "id": self.id,
            "title": self.title,
            "cover_url": self.cover_url,
            "description": self.description,
            "anchor_id": self.anchor_id,
            "anchor_name": self.anchor_name,
            "stream_name": self.stream_name,
            "status": self.status,
            "replay_url": self.replay_url,
            "replay_duration": self.replay_duration,
            "started_at": self.started_at.isoformat() if self.started_at else None,
            "ended_at": self.ended_at.isoformat() if self.ended_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
        if include_stream:
            data["has_replay"] = bool(self.replay_url)
        return data
