# Live

本地低延时直播 Demo：Flask 后端 + React 控制台 + MediaMTX 收流，支持摄像头/屏幕采集推流与 Web 观看。

```bash
git clone git@github.com:ZSH-HSZ/live.git
cd live
```

## 功能

- 创建 / 管理直播间（标题、主播、状态）
- **服务端 Python 推流**：Web 选择摄像头或屏幕，一键调用 `push_camera_whip.py` 推 WHIP
- **低延时观看**：观众页通过 WHEP（WebRTC）播放，亚秒级延迟
- **分享观看链接**：复制 `/watch/<id>`，浏览器打开即可看直播
- 可选 OBS RTMP 推流、多协议拉流地址（HLS / RTMP / RTSP / WHEP）

## 技术栈

| 层级 | 技术 |
|------|------|
| 后端 | Python 3.12、Flask、SQLAlchemy |
| 前端 | React 19、TypeScript、Vite、React Router |
| 流媒体 | MediaMTX（WHIP / WHEP / HLS / RTMP） |
| 推流脚本 | aiortc + PyAV（`scripts/push_camera_whip.py`） |

## 项目结构

```
live/
├── app/                    # Flask 后端
│   ├── api/                # REST API
│   ├── models/             # 数据模型
│   └── services/           # 业务逻辑（直播、推拉流、摄像头推流）
├── frontend/               # React 前端
│   └── src/
│       ├── components/     # LiveDetail、WatchPage 等
│       └── router.tsx      # 路由配置
├── scripts/
│   ├── start-mediamtx.sh   # 启动 MediaMTX
│   └── push_camera_whip.py # 摄像头 / 屏幕 WHIP 推流
├── mediamtx.yml            # MediaMTX 配置
├── run.py                  # 后端入口
└── requirements.txt
```

## 环境要求

- **Python** 3.12+
- **Node.js** 22+（见 `frontend/.nvmrc`）
- **ffmpeg**（枚举本机摄像头 / 屏幕设备，macOS 可 `brew install ffmpeg`）
- **curl**（首次启动 MediaMTX 时自动下载二进制）

## 快速开始

### 1. 克隆与依赖

```bash
git clone git@github.com:ZSH-HSZ/live.git
cd live

# Python 后端
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pip install -r requirements-whip.txt

# 前端
cd frontend
nvm use    # 或自行切换到 Node 22+
npm install
cd ..
```

### 2. 启动 MediaMTX（收流服务）

```bash
sh scripts/start-mediamtx.sh
```

默认端口：

| 协议 | 端口 |
|------|------|
| RTMP | 1935 |
| HLS | 8888 |
| WebRTC (WHIP/WHEP) | 8889 |

### 3. 启动后端

```bash
source .venv/bin/activate
python run.py
```

API 默认：`http://127.0.0.1:21000`

### 4. 启动前端

```bash
cd frontend
npm run dev
```

控制台：`http://127.0.0.1:5173`

## 使用流程

1. 打开控制台，创建直播间
2. 在列表选中直播，下拉选择摄像头或 **Capture screen**（屏幕共享）
3. 点击 **开始直播** → 后端启动 Python 推流进程
4. 页面自动连接 WHEP 预览观众端画面
5. 点击 **复制直播链接**，将 `http://127.0.0.1:5173/watch/<id>` 发给观众

### 路由

| 路径 | 说明 |
|------|------|
| `/` | 直播控制台 |
| `/watch/:id` | 观众观看页（WHEP 低延时） |

### 命令行推流（可选）

```bash
# 列出设备
python scripts/push_camera_whip.py --list-devices

# 指定设备推流
python scripts/push_camera_whip.py \
  --whip-url "http://127.0.0.1:8889/live/<stream_name>/whip" \
  --device 1
```

未手动指定 `--width` / `--height` 时，脚本会探测设备原生分辨率（屏幕共享不再固定 720p）。

## 主要 API

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/lives` | 创建直播 |
| GET | `/api/lives` | 直播列表 |
| GET | `/api/lives/<id>/push-url` | 推流地址 |
| GET | `/api/lives/<id>/pull-urls` | 拉流地址 |
| GET | `/api/cameras` | 本机摄像头列表 |
| POST | `/api/lives/<id>/push/start` | 启动服务端 Python 推流 |
| POST | `/api/lives/<id>/push/stop` | 停止推流 |
| POST | `/api/lives/<id>/start` | 标记开播 |
| POST | `/api/lives/<id>/stop` | 结束直播 |

健康检查：`GET /health`

## 环境变量

可在项目根目录创建 `.env`：

```env
PORT=21000
FLASK_ENV=development
DATABASE_URL=sqlite:///live.db
STREAM_MODE=local
PUSH_HOST=127.0.0.1:1935
PULL_HOST=127.0.0.1
HLS_PORT=8888
WEBRTC_PORT=8889
LIVE_APP_NAME=live
```

## 构建前端

```bash
cd frontend
npm run build
```

产物在 `frontend/dist/`。

## 常见问题

**推流启动失败**  
确认 MediaMTX 已启动，且所选摄像头/屏幕未被其他程序占用。日志见 `logs/push_<live_id>.log`。

**屏幕共享画面模糊**  
先停止直播再重新开始，确保使用设备原生分辨率采集。

**观众页无法播放**  
确认主播已开播，且浏览器可访问 MediaMTX 的 8889 端口（局域网观看需用主机 IP 替代 `127.0.0.1`）。

## License

MIT
