from flask import Flask
from flask_cors import CORS

from app.config import config_map
from app.extensions import db


def create_app(config_name: str = "default") -> Flask:
    app = Flask(__name__)
    app.config.from_object(config_map.get(config_name, config_map["default"]))

    CORS(app)
    db.init_app(app)

    from app.api import api_bp

    app.register_blueprint(api_bp, url_prefix="/api")

    @app.get("/")
    def index():
        return {
            "code": 0,
            "message": "StreamDesk API",
            "data": {"frontend": "Use Vite dev server or Nginx static build"},
        }

    @app.get("/health")
    def health():
        return {"code": 0, "message": "ok", "data": {"status": "healthy"}}

    with app.app_context():
        db.create_all()

    return app
