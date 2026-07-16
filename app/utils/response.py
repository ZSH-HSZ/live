from flask import jsonify


def success(data=None, message: str = "ok"):
    return jsonify({"code": 0, "message": message, "data": data})


def error(message: str, code: int = 1, http_status: int = 400, data=None):
    return jsonify({"code": code, "message": message, "data": data}), http_status
