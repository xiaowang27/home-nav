# NAS 部署指南

本文假设你已经拿到项目代码，目标是在 NAS 上用 Docker Compose 跑起来，并通过 NAS 上已有的 nginx 以 `/nav/` 子路径访问。

## 0. 前置条件

- NAS 上已安装 Docker 与 Docker Compose 插件
- NAS 上已有 nginx（可以是系统自带的、套件装的，或 docker 容器）
- 一个能 SSH 到 NAS 的终端（或者用 NAS 的 SSH 面板）

## 1. 准备环境变量

```bash
cd /volume1/docker/home-nav     # 换成你自己的目录
cp .env.example .env
```

生成加密密钥并填入 `.env`：

```bash
openssl rand -hex 32
```

```ini
MASTER_KEY=<生成的 64 位十六进制>
ADMIN_PASSWORD=<你想要的初始密码>
ADMIN_USERNAME=admin
BASE_PATH=/nav
HOST_PORT=8787
BIND_ADDR=127.0.0.1
```

`BIND_ADDR=127.0.0.1` 表示只允许本机访问，由 nginx 转出去。如果你希望局域网里直接 `http://NAS_IP:8787` 访问，把它改成 `0.0.0.0`（此时导航页是公开的，凭据仍然需要登录）。

## 2. 启动

```bash
docker compose up -d --build
docker compose logs -f home-nav
```

日志出现下面这行就是起来了：

```
[home-nav] 服务已启动: http://0.0.0.0:8787/nav/
```

本机自检：

```bash
curl http://127.0.0.1:8787/nav/api/health
# {"ok":true,"time":"..."}
```

## 3. 配置 nginx

### 3.1 nginx 跑在宿主机上（群晖套件 / 系统自带 / 独立机器）

把 `deploy/nginx/home-nav.conf` 里的 `location` 段落加进你的 `server` 块：

```nginx
location = /nav { return 301 /nav/; }

location /nav/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

改完 `nginx -t` 检查语法再 reload。

### 3.2 nginx 本身是 docker 容器

让 nginx 容器加入 home-nav 的网络，然后反代服务名：

```bash
docker network connect home-nav_default <nginx 容器名>
```

```nginx
location = /nav { return 301 /nav/; }

location /nav/ {
    proxy_pass http://home-nav:8787/;
    proxy_http_version 1.1;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## 4. 访问

浏览器打开 `http://<NAS 地址>/nav/`

- 公开可见：卡片、分类、搜索
- 登录：`http://<NAS 地址>/nav/login`，默认账号 `admin`
- 管理：`http://<NAS 地址>/nav/admin`

## 5. HTTPS（推荐）

局域网自用可以先用 HTTP，但 HTTPS 有两个实际好处：浏览器的剪贴板 API 只在安全上下文可用，登录 Cookie 也能带上 `Secure` 标记。

如果 NAS 上已经有证书，直接在 nginx 的 `server` 块里加 `ssl_certificate` / `ssl_certificate_key`，再把 `location /nav/` 放进去即可。

没有证书也可以用自签证书：局域网浏览器会提示一次"不安全"，但不影响使用（登录 Cookie 会因为非安全上下文而不带 Secure，功能正常）。

## 6. 防火墙

- 如果通过 nginx 访问：只需放行 nginx 的端口（80/443）。
- 如果 `BIND_ADDR=0.0.0.0`：记得放行 `HOST_PORT`（默认 8787）。
- 不建议把 8787 直接暴露到公网。一定要公网访问的话，建议用 Tailscale / WireGuard / frp 之类的私有通道，而不是做公网端口映射。

## 7. 备份

```bash
cd /volume1/docker/home-nav
bash deploy/backup.sh
```

备份落在 `./backups/`，是一个可直接用 SQLite 打开的 `.db` 文件。把它和 `.env` 里的 `MASTER_KEY` 一起同步到你的备份盘——只有数据库没有密钥，账号密码是读不出来的。

定时备份（crontab，每天 03:17）：

```
17 3 * * * cd /volume1/docker/home-nav && bash deploy/backup.sh >> /volume1/docker/home-nav/backups/cron.log 2>&1
```

## 8. 升级

```bash
cd /volume1/docker/home-nav
git pull
docker compose up -d --build
```

数据在 `home-nav-data` 数据卷里，升级不会丢。

## 9. 排查清单

| 现象 | 排查方向 |
|---|---|
| 502 Bad Gateway | 容器没起来：`docker compose ps`、`docker compose logs home-nav`；端口不对：核对 `.env` 的 `HOST_PORT` |
| 页面白屏 | 看浏览器控制台；多半是 `VITE_BASE_PATH` 与 nginx `location` 不一致 |
| 样式丢失 | `proxy_pass` 少了末尾斜杠，导致 `/nav/assets/*` 没有正确映射 |
| 404 | 访问路径没带 `/nav/`，或者漏了 `location = /nav { return 301 /nav/; }` |
| 登录后马上掉线 | Cookie 被拦：确认 nginx 没有做 `proxy_cookie_path` 改写；浏览器拦截了第三方 Cookie |
| 复制密码没反应 | HTTP 下剪贴板 API 不可用，手动选中复制，或配 HTTPS |
| 数据看不到 | `docker compose exec home-nav ls -la /app/data` 确认数据库文件存在 |
| 自动获取图标失败 | 容器要能访问目标站点：内网服务用 NAS 内网地址；公网站点需要 NAS 有外网。也可以改成手动上传 |
| 背景图上传失败 | 单张不能超过 8MB；请求体上限已放到 12MB，超过会返回 413 |
| 改了 MASTER_KEY 密码全空 | 旧数据用旧密钥加密的，恢复旧密钥即可 |

查看后端日志里的解密错误：

```bash
docker compose logs home-nav | grep 解密
```

## 10. 数据目录说明

| 路径 | 内容 |
|---|---|
| `/app/data/home-nav.db` | SQLite 主库（条目、分类、用户、会话） |
| `/app/data/home-nav.db-wal` / `-shm` | WAL 模式的附属文件（正常运行时存在是正常的） |
| `/app/data/icons/` | 上传或自动抓取的图标文件 |
| `/app/data/backgrounds/` | 上传的自定义背景图 |
| `/app/public` | 前端打包产物（只读） |

在宿主机上直接查数据：

```bash
docker compose exec home-nav node -e "
const Database = require('better-sqlite3');
const db = new Database('/app/data/home-nav.db', { readonly: true });
console.log(db.prepare('SELECT title, url, category_id FROM entries').all());
"
```
