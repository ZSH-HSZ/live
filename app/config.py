import os
from datetime import timedelta


def _env_bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


class Config:
    """应用基础配置。"""

    SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-key-change-me")
    SQLALCHEMY_DATABASE_URI = os.getenv("DATABASE_URL", "sqlite:///live.db")
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JSON_AS_ASCII = False

    # local: 本机 MediaMTX Demo；cdn: 云厂商推拉流
    STREAM_MODE = os.getenv("STREAM_MODE", "local")

    # 本地 Demo 默认指向本机 MediaMTX
    PUSH_HOST = os.getenv("PUSH_HOST", "127.0.0.1:1935")
    PULL_HOST = os.getenv("PULL_HOST", "127.0.0.1")
    HLS_PORT = int(os.getenv("HLS_PORT", "8888"))
    WEBRTC_PORT = int(os.getenv("WEBRTC_PORT", "8889"))
    RTSP_PORT = int(os.getenv("RTSP_PORT", "8554"))

    # CDN 模式域名（STREAM_MODE=cdn 时使用）
    PUSH_DOMAIN = os.getenv("PUSH_DOMAIN", "push.example.com")
    PULL_DOMAIN = os.getenv("PULL_DOMAIN", "pull.example.com")
    APP_NAME = os.getenv("LIVE_APP_NAME", "live")
    STREAM_AUTH_KEY = os.getenv("STREAM_AUTH_KEY", "stream-auth-key")
    STREAM_AUTH_ENABLED = _env_bool("STREAM_AUTH_ENABLED", default=False)

    PUSH_URL_EXPIRE = timedelta(hours=int(os.getenv("PUSH_URL_EXPIRE_HOURS", "24")))
    PULL_URL_EXPIRE = timedelta(hours=int(os.getenv("PULL_URL_EXPIRE_HOURS", "6")))


class DevelopmentConfig(Config):
    DEBUG = True


class ProductionConfig(Config):
    DEBUG = False


config_map = {
    "development": DevelopmentConfig,
    "production": ProductionConfig,
    "default": DevelopmentConfig,
}
