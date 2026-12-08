# Home-Nav · 个人私有云导航页

把 NAS 上跑着的私有服务和常用书签收在同一页。**访客能看到卡片，管理员登录后才能看到每个服务保存的账号和密码。**

- 统一条目模型：书签和私有服务是同一种东西——一个可以点开新标签页的地址
- 两级可见性：导航页公开可见，凭据只在登录后解密显示
- 凭据加密落库：AES-256-GCM，密钥由环境变量 `MASTER_KEY` 提供
- 图标四种来源：emoji / 字符、图片链接、上传本地图片、从站点自动抓 favicon
- 深空 HUD 视觉：霓虹描边、玻璃面板、卡片聚光灯，背景可自由更换
- 子路径部署：以 `/nav/` 挂在 NAS 上已有的 nginx 后面，无需独占域名
- 单容器：Node 同时托管前端静态资源与 API，数据是一个 SQLite 单文件
- 深色模式（跟随系统 + 手动切换）、搜索、分类筛选、条目排序
- 备份 / 恢复：SQLite 在线备份脚本，一条命令出档

## 目录结构

```
home-nav/
├── docker-compose.yml      # 部署入口
├── .env.example             # 环境变量模板（复制为 .env）
├── dev.sh                   # 本地开发一键启动（自动生成 .env、拉起前后端）
├── server/                  # Node.js 后端（Express + better-sqlite3）
│   ├── Dockerfile           # 多阶段构建：前端产物 + 后端运行时
│   ├── docker-entrypoint.sh # 启动时修正挂载卷属主，再降权到 node 运行
│   ├── .env.example         # 后端本地环境变量模板（复制为 .env）
│   └── src/
│       ├── index.js         # 启动入口
│       ├── app.js           # Express 应用、中间件、静态资源与 SPA 回退
│       ├── routes.js        # 全部 REST 接口
│       ├── auth.js          # 会话、Cookie、鉴权中间件
│       ├── crypto.js        # AES-256-GCM 加密 + scrypt 口令哈希
│       ├── db.js            # SQLite 连接与建表
│       ├── loadEnv.js       # .env 加载（零依赖，真实环境变量优先）
│       └── config.js        # 环境变量解析
├── web/                     # Vue 3 + TypeScript + Vite 前端
│   ├── .env.example         # 前端本地环境变量模板（复制为 .env）
│   ├── public/favicon.svg   # 站点图标（构建时原样复制到 dist 根目录）
│   └── src/
│       ├── views/           # 导航页 / 登录页 / 管理页
│       ├── components/      # 卡片、凭据条、编辑弹窗、侧边导轨
│       ├── stores/          # Pinia：登录态、条目与分类
│       ├── api/client.ts    # 请求封装（自动跟随 base 子路径）
│       └── styles/base.css  # 设计系统（浅色/深色两套变量）
└── deploy/
    ├── nginx/home-nav.conf  # 反向代理参考配置
    ├── backup.sh            # 数据备份
    ├── restore.sh           # 数据恢复
    ├── NAS-DEPLOY.md        # 离线镜像部署指南（本地打包 → NAS 导入）
    ├── compose.nas.yml      # NAS 端 compose（用 image 而非 build，变量走 .env）
    ├── compose.nas.inline.yml  # NAS 端 compose（变量写死，不需 .env；含密钥，不入库）
    ├── .env.nas.example     # NAS 端环境变量模板
    └── oci-to-docker-archive.py  # OCI 格式转 legacy docker archive
```

## 快速开始（Docker）

```bash
git clone https://github.com/xiaowang27/home-nav.git && cd home-nav
cp .env.example .env

# 生成加密密钥，写进 .env 的 MASTER_KEY
openssl rand -hex 32
```

编辑 `.env`，至少填两处：

```ini
MASTER_KEY=<上面生成的 64 位十六进制>
ADMIN_PASSWORD=<你想要的初始密码>
```

启动：

```bash
docker compose up -d --build
docker compose logs -f home-nav     # 看启动日志
```

容器会监听宿主机 `127.0.0.1:8787`（可用 `.env` 的 `HOST_PORT` 改），把这个地址反代到 nginx 的 `/nav/` 即可。

## 部署到 NAS（离线镜像方式）

NAS 上没有源码、也不方便跑构建时，可以在本机构建镜像，导出成 tar，再从 NAS 网页端导入：

```bash
# 1. 构建（arm64；NAS 是 x86_64 就换成 --platform linux/amd64）
docker buildx build --platform linux/arm64 --build-arg VITE_BASE_PATH=/nav/ \
  -f server/Dockerfile -t home-nav:latest --output type=docker,dest=dist/home-nav-arm64-oci.tar .

# 2. 转成 legacy docker archive（Docker Desktop 29 导出的是 OCI 格式，群晖/威联通导不进去）
python3 deploy/oci-to-docker-archive.py \
  dist/home-nav-arm64-oci.tar dist/home-nav-arm64-latest.tar home-nav:latest
```

然后在 NAS 的 **Container Manager → 镜像 → 导入** 里选 `home-nav-arm64-latest.tar`，
导入后按 `deploy/compose.nas.yml` 创建容器即可。完整步骤、环境变量、备份恢复见
**[deploy/NAS-DEPLOY.md](deploy/NAS-DEPLOY.md)**。

> ⚠️ 前端基准路径 `/nav/` 是**构建期**固化进镜像的。改子路径必须重新构建镜像，
> 只改环境变量不生效。

## nginx 配置

`deploy/nginx/home-nav.conf` 里有完整参考配置，核心是两行：

```nginx
location = /nav { return 301 /nav/; }

location /nav/ {
    proxy_pass http://127.0.0.1:8787/;   # 末尾斜杠 = 剥掉 /nav/ 前缀
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

末尾的斜杠很关键：它让 nginx 把 `/nav/` 前缀去掉再转发，应用只看到 `/` 和 `/api/*`。前端本身是以 `/nav/` 为基准打包的，所以浏览器地址栏仍然是 `/nav/xxx`，页面内跳转不会出现 404。

如果你的 nginx 本身也是 docker 容器，把 `proxy_pass` 的地址换成容器网络里的服务名即可，详见配置文件里的写法 B。

## 首次登录

- 地址：`http://<NAS 地址>/nav/login`
- 账号：`ADMIN_USERNAME`，默认 `admin`
- 密码：`.env` 里的 `ADMIN_PASSWORD`；如果留空，容器启动日志里会打印随机生成的密码（`docker compose logs home-nav`）

登录后进入 `/nav/admin` 管理条目与分类；**管理 → 账户**里可以改密码、改用户名所属的管理员账号（改密码需要输入当前密码）。

## 导航页能做什么

| 能力 | 说明 |
|---|---|
| 卡片跳转 | 点卡片任意位置在新标签页打开目标地址，右上角 `↗` 也可以 |
| 搜索 | 顶部搜索框按标题、地址、描述、标签过滤 |
| 分类 | 左侧导轨切换分类，未归类的条目归到「未分类」 |
| 凭据查看 | 登录后卡片底部出现琥珀色凭据条，`显示` 看明文，`复制` 一键复制 |
| 深色模式 | 右上角按钮切换，默认跟随系统 |
| 排序 | 管理页用 `↑` `↓` 调整条目顺序 |

未登录时卡片右下角会显示「凭据已隐藏」，提示这条记录有账号密码但需要登录。

## 外观与背景

管理页 **外观** 标签页可以换背景，四选一：

| 类型 | 说明 |
|---|---|
| 预设 · 星云（默认） | 青 / 蓝 / 琥珀三层柔光 |
| 预设 · 极光 | 缓慢漂移的渐变 |
| 预设 · 网格 | 技术图纸式的线框 |
| 预设 · 纯色 | 只有底色 |
| 图片 | 上传本地图片（PNG / JPG / GIF / WEBP，≤ 8MB），或粘贴图片链接 |

用图片背景时还有两个滑块：

- **遮罩浓度**：给图片盖一层底色，保证卡片文字可读（默认 55%）
- **模糊度**：把图片虚化，做成氛围背景

背景是**全局设置**，存服务端，访客看到的也是同一张。图片存在 `data/backgrounds/`，跟着数据卷一起备份。

右上角按钮可以在深色（默认）和浅色之间切换；深色是深空 HUD 风格，浅色是同一套结构的日间版本。

## 图标

每个条目可以配一个图标，四种来源任选：

| 方式 | 怎么用 | 说明 |
|---|---|---|
| 字符 / emoji | 图标输入框里直接填 | 例如 `🎬`、`N`，渲染成带主题色的圆角方块 |
| 图片链接 | 图标输入框里粘贴 `https://…` | 由浏览器直接加载；加载慢或失败会自动退回首字母 |
| 上传图片 | 编辑条目 →「上传图片」 | PNG / JPG / GIF / WEBP / ICO / SVG，单张 ≤ 512KB，存到服务器本地 |
| 自动获取 | 编辑条目 →「从地址自动获取」 | 后端去目标站点抓 `/favicon.ico` 或首页 HTML 里的 `<link rel="icon">`，抓到后存本地 |

留空则用标题首字生成一个主题色块。

管理页还有一个 **「自动补全图标」** 按钮：一键给所有还没设图标的条目各抓一次站点图标。

几点注意：

- 上传和自动获取的图标存在 `data/icons/`，跟着数据卷一起备份
- 自动获取由后端发起，所以要求**容器能访问到目标站点**——内网服务没问题，公网站点需要 NAS 有外网
- 自动获取只接受 http / https，单个图标超过 512KB 会被丢弃
- 图标读取是公开的（访客也要看卡片），所以接口只允许访问自己生成的文件名，且响应头锁死了脚本能力

## 安全模型

- 导航页与条目列表对访客公开（只含标题、地址、描述、标签）
- 账号与密码使用 `MASTER_KEY` 做 AES-256-GCM 加密后存库，只有通过登录拿到会话的用户才会被解密下发
- 会话是服务端存表、客户端持 httpOnly Cookie（默认 30 天），密码本身用 scrypt 加盐哈希存储
- 接口层面前端拿不到密钥，密钥只存在于后端进程环境变量里

⚠️ `MASTER_KEY` 丢了，已保存的账号密码将无法解密（条目本身还在，只是凭据读不出来）。请把它和数据库备份放在一起保管。

## API 一览

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/health` | 公开 | 健康检查 |
| GET | `/api/entries` | 公开 | 条目列表；登录时附带账号密码 |
| POST/PATCH/DELETE | `/api/entries` | 管理员 | 条目增改删 |
| GET | `/api/categories` | 公开 | 分类列表（含条目数） |
| POST/PATCH/DELETE | `/api/categories` | 管理员 | 分类增改删 |
| POST | `/api/auth/login` / `logout` | 公开 | 登录 / 退出 |
| GET | `/api/auth/me` | 公开 | 当前登录用户（未登录 401） |
| PATCH | `/api/auth/password` | 管理员 | 修改密码 |
| GET | `/api/export` | 管理员 | 导出全部数据为 JSON |
| GET | `/api/settings` | 公开 | 读取外观设置（背景、遮罩、模糊） |
| PUT | `/api/settings` | 管理员 | 修改外观设置 |
| GET | `/api/background/:name` | 公开 | 读取本地上传的背景图 |
| POST | `/api/background/upload` | 管理员 | 上传背景图（base64，≤8MB） |
| GET | `/api/icons/:name` | 公开 | 读取本地图标文件 |
| POST | `/api/icons/upload` | 管理员 | 上传图标（base64，≤512KB） |
| POST | `/api/icons/fetch` | 管理员 | 从站点抓取 favicon 并存本地 |

## 备份与恢复

```bash
bash deploy/backup.sh          # 生成 backups/home-nav-<时间戳>.db
bash deploy/restore.sh backups/home-nav-20260101-120000.db
```

备份走 SQLite 在线备份接口，文件一致可用；脚本默认保留最近 30 份。

也可以在管理页 **账户 → 导出 JSON** 得到一份明文可读的 JSON（含解密后的账号密码），适合做可读的快照。

## 本地启动与调试

### 最省事：一条命令

```bash
./dev.sh
```

脚本会自动生成 `server/.env`（含随机 MASTER_KEY，初始密码 `dev123456`）与 `web/.env`，
装好依赖后同时拉起前后端。Ctrl+C 一起停止。两个 `.env` 都已在 `.gitignore` 里，不会被提交。

打开 **http://localhost:5273/nav/** 即可。Vite 已经把 `/nav/api` 代理到 `127.0.0.1:8787`，所以开发时不需要另外跑 nginx。

### 手动分两个终端

```bash
# ---- 终端 1：后端（端口 8787，改代码自动重启）----
cd server
npm install
cp .env.example .env        # 填 MASTER_KEY，或让 dev.sh 帮你生成
npm run dev
```

```bash
# ---- 终端 2：前端（端口 5273，改代码热更新）----
cd web
npm install
cp .env.example .env        # VITE_BASE_PATH=/nav/
npm run dev
```

后端会自动读取 `server/.env`（真实环境变量优先级更高），不用再在命令行拼一长串变量。

| 端口 | 服务 | 说明 |
|---|---|---|
| 5273 | Vite dev server | 浏览器访问这个；前端热更新 |
| 8787 | Node 后端 | Vite 代理过来的 API 直达这里；也可以直接 curl 它 |

### 几个调试要点

**后端自动重启**：`npm run dev` 用的是 `node --watch`，改 `server/src/**` 会自动重启。想下断点就换成：

```bash
node --inspect src/index.js      # 然后在 VS Code 里 attach 到 8787
```

**前端热更新**：改 `web/src/**` 立即生效，无需重启；`.vue` 文件的样式改动也是即时生效的。

**看后端请求日志**：每个 `/api/*` 请求都会打一行，能直接看出状态码、耗时、有没有带上会话：

```
[home-nav] 200 POST /nav/api/auth/login 39ms sess=- cookie=n
[home-nav] 201 POST /nav/api/categories 0ms sess=admin cookie=y
```

`sess=-` 且 `cookie=n` 表示这次请求没带会话（登录态丢失）；`cookie=y` 却仍然 401，
说明是服务端会话校验的问题。容器部署下用 `docker compose logs -f home-nav` 看同一份日志。

**直接调接口**（比在浏览器里点更快）：

```bash
# 登录并把会话存进 cookie
curl -s -c /tmp/hn.txt -X POST http://127.0.0.1:8787/nav/api/auth/login \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"dev123456"}'

# 用 cookie 创建一个条目
curl -s -b /tmp/hn.txt -X POST http://127.0.0.1:8787/nav/api/entries \
  -H 'Content-Type: application/json' \
  -d '{"title":"Jupyter","url":"http://192.168.1.20:8888","account":"me","password":"pw"}'
```

**数据库在哪儿**：默认落在 `server/data/home-nav.db`（WAL 模式，所以旁边还有 `-wal` / `-shm` 两个文件，正常）。

```bash
# 直接查数据
sqlite3 server/data/home-nav.db "SELECT id,title,url FROM entries;"

# 想从零开始：停掉后端，删掉 data 目录，重启即可重建
rm -rf server/data
```

**清空浏览器登录态**：退出登录按钮即可；或直接在浏览器控制台删掉 `hn_session` cookie。

### 本地验证"生产模式"

想确认打包产物和子路径没问题，就按生产的方式跑一遍：

```bash
cd web && VITE_BASE_PATH=/nav/ npx vite build     # 产出 web/dist
cd ../server
MASTER_KEY=$(openssl rand -hex 32) ADMIN_PASSWORD=dev123456 \
BASE_PATH=/nav PORT=8787 DATA_DIR=./data STATIC_DIR=../web/dist \
npm start
```

然后访问 **http://127.0.0.1:8787/nav/**——此时前端由 Node 直接托管，路径与 NAS 上 nginx 反代的形态完全一致。


## 常见问题

**打开 `/nav/` 白屏或 404**
检查 nginx 的 `proxy_pass` 末尾有没有那个斜杠；没有斜杠时应用也能工作，但静态资源路径会不匹配。也可以在 `.env` 里把 `BASE_PATH` 与 `VITE_BASE_PATH` 一起调整。

**登录后刷新又变成未登录**
检查浏览器是否禁用了 Cookie，或 nginx 是否有 `proxy_cookie_path` 之类的改写。

**复制按钮没反应**
浏览器只在安全上下文（HTTPS 或 localhost）下提供剪贴板 API，局域网走 HTTP 时会退回 `execCommand`，个别浏览器仍可能失败——此时手动选中复制即可。给 nginx 配上 HTTPS 就能彻底解决。

**改了 `MASTER_KEY` 之后密码显示为空**
这是预期行为：旧数据是用旧密钥加密的。请从备份恢复旧密钥，或重新填写密码。

**想改子路径（比如 `/home/`）**
同时改三处：`.env` 的 `BASE_PATH` 与 `VITE_BASE_PATH`、compose 的 `build.args.VITE_BASE_PATH`、nginx 的 `location`，然后 `docker compose up -d --build`。
