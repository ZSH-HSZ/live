#!/usr/bin/env bash
# 本机启动 MediaMTX（推荐，摄像头 WebRTC 更稳）
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN_DIR="$ROOT/.bin"
VERSION="1.11.3"
CFG="$ROOT/mediamtx.yml"

mkdir -p "$BIN_DIR"
cd "$BIN_DIR"

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) ARCH="amd64" ;;
  arm64|aarch64) ARCH="arm64" ;;
  *) echo "不支持的架构: $ARCH"; exit 1 ;;
esac

NAME="mediamtx_v${VERSION}_${OS}_${ARCH}"
TGZ="${NAME}.tar.gz"
URL="https://github.com/bluenviron/mediamtx/releases/download/v${VERSION}/${TGZ}"

if [[ ! -x "$BIN_DIR/mediamtx" ]]; then
  echo "下载 MediaMTX $VERSION ..."
  curl -fsSL -o "$TGZ" "$URL"
  tar -xzf "$TGZ"
  rm -f "$TGZ"
  chmod +x mediamtx
fi

echo "启动 MediaMTX（RTMP 1935 / HLS 8888 / WebRTC 8889）..."
echo "配置: $CFG"
exec "$BIN_DIR/mediamtx" "$CFG"
