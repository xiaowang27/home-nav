# Home-Nav · NAS 部署指南（离线镜像方式）

适用于：本机构建镜像 → 导出 tar → NAS 网页端导入 → 容器里运行。

## 0. 前提信息

| 项 | 值 |
|---|---|
| 镜像架构 | `linux/arm64`（本机 Apple Silicon 直接原生构建，无需跨架构模拟） |
| 镜像标签 | `home-nav:latest` |
| 镜像文件 | `dist/home-nav-arm64-latest.tar`（272 MB，legacy docker archive 格式） |
| 前端基准路径 | `/nav/`（构建期固化在镜像里） |
| 访问地址 | `http://<NAS_IP>:8787/nav/` |
| 数据位置 | 容器内 `/app/data`，映射到 Docker 卷 `home-nav-data` |

> ⚠️ 文件必须是 **legacy docker archive 格式**（含 `manifest.json` 与 `<sha>/layer.tar`）。
> Docker Desktop 29（containerd image store）的 `docker save` 默认导出的是 OCI layout，
> 群晖 / 威联通底层的 `docker load`（Docker 20.10）**导入会失败**。
> 本目录下的 tar 已经是转换好的 legacy 格式，可直接导入。

## 1. 导入镜像（NAS 网页端）

1. 把 `dist/home-nav-arm64-latest.tar` 上传到 NAS（例如用 File Station 传到 `/volume1/docker/`）
2. 群晖：**Container Manager → 镜像 → 导入** → 选择 `home-nav-arm64-latest.tar` → 确认
   威联通：**Container Station → 镜像 → 导入** → 选择同一个 tar 文件
3. 导入完成后，镜像列表里应出现 `home-nav:latest`

> 已有 SSH 的话也可以完全跳过网页端：`docker load -i home-nav-arm64-latest.tar`。

## 2. 创建容器

### ⚠️ 先看这一条，否则一定报「无效的配置文件」

| 事项 | 要求 |
|---|---|
| **文件名** | 群晖 Container Manager 的「项目」功能**只认** `docker-compose.yml` 或 `compose.yml`。上传后必须重命名（SSH 下用 `docker compose -f xxx.yml` 则不用改名） |

诊断命令（在 NAS 的 SSH 里跑，能直接看到真实报错）：

```bash
cd /volume1/docker/home-nav
docker compose config      # 正常会打印展开后的完整配置；报错就说明是解析问题
docker compose up -d
```

### 方式 A：变量写死在 compose 里（推荐，最省事）

用 `deploy/compose.nas.inline.yml`——所有变量都是字面量，**不需要 `.env`，不需要额外填任何东西**，
上传后改名为 `docker-compose.yml` 即可：

```bash
cd /volume1/docker/home-nav
# 上传 compose.nas.inline.yml 后改名为 docker-compose.yml
docker compose up -d
docker compose logs -f
```

文件里已经填好的值（**具体密钥见 `compose.nas.inline.yml`，该文件含明文密钥、已加入 `.gitignore`、不入库**）：

| 变量 | 值 |
|---|---|
| `MASTER_KEY` | 一串 64 位十六进制（生成方式：`openssl rand -hex 32`） |
| `ADMIN_USERNAME` | `admin` |
| `ADMIN_PASSWORD` | 已填好的初始密码（登录后可在「管理 → 账户」里改） |
| `BASE_PATH` | `/nav` |
| 端口 | `8787` |

**上传前请把 `ADMIN_PASSWORD` 改成你自己的**，或者换一把密钥：

```bash
openssl rand -hex 32     # 生成新的 MASTER_KEY，替换文件里的那一行
```

> ⚠️ 这个文件含明文密钥。已经加进 `.gitignore`，**不要提交到 git**，也别分享给别人。
> ⚠️ 换 `MASTER_KEY` 会导致已存的账号密码解不开——要换请先备份数据卷。

### 方式 B：变量放在 .env 里（适合密钥不想进 compose 文件）

把 `deploy/compose.nas.yml` 和 `deploy/.env.nas.example` 传到同一个目录，然后：

```bash
cd /volume1/docker/home-nav
cp .env.nas.example .env
vi .env                 # 填 MASTER_KEY / ADMIN_PASSWORD
docker compose -f compose.nas.yml up -d     # 文件已改名为 docker-compose.yml 时可省略 -f
docker compose -f compose.nas.yml logs -f
```

`compose.nas.yml` 与项目根 `docker-compose.yml` 的区别：改用 `image:` 而不是 `build:`（NAS 上没有源码），并且端口绑定到 `0.0.0.0`，局域网才能访问。

> `.env` 缺失或 `MASTER_KEY` 为空时，compose 会在**解析阶段**直接退出，界面显示为「无效的配置文件」。
> 另外 **File Station 默认隐藏以 `.` 开头的文件**，上传 `.env.nas.example` 时要去
> 「设置 → 隐藏的文件」取消勾选，否则根本传不上去。

也可以不用 `.env`，直接把变量导出到当前 shell 再启动（临时方案，重启后失效）：

```bash
export MASTER_KEY=$(openssl rand -hex 32)
export ADMIN_PASSWORD=pw123456
docker compose -f compose.nas.yml up -d
```

### 方式 C：NAS 网页端逐项填（无 SSH、也不用 compose 文件）

在 Container Manager 里「项目」或「容器 → 创建」，逐项填这些参数：

| 项目 | 值 |
|---|---|
| 镜像 | `home-nav:latest` |
| 容器名称 | `home-nav` |
| 端口映射 | 本机端口 `8787` → 容器端口 `8787`（TCP） |
| 环境变量 | `MASTER_KEY` = 下面生成的值<br>`BASE_PATH` = `/nav`<br>`PORT` = `8787`<br>`DATA_DIR` = `/app/data`<br>`STATIC_DIR` = `/app/public`<br>`ADMIN_USERNAME` = `admin`<br>`ADMIN_PASSWORD` = 你设的初始密码<br>`SESSION_TTL_DAYS` = `30` |
| 文件夹 / 卷 | 新建卷 `home-nav-data` → 挂载到 `/app/data` |
| 重启策略 | 容器退出时总是重新启动 |

生成 `MASTER_KEY`（在本地或 NAS 上执行，**保存好，丢了已存的密码就解不开**）：

```bash
openssl rand -hex 32
```

## 2.5 不想挂 nginx：直接用容器端口

镜像里 Node 同时托管前端静态资源和 API，**nginx 不是运行依赖**。它只是站在前面做三件事：
挂在 `/nav/` 子路径和其他应用共存、提供 HTTPS 证书、提供公网入口。

如果这三件事你都不需要，可以跳过 nginx，直接用容器端口。

### 局域网直连（最常见）

把 compose 里的端口绑定从 `127.0.0.1` 改成 `0.0.0.0`：

```yaml
ports:
  - "8787:8787"      # 原来是 "127.0.0.1:8787:8787"
```

然后访问：

```
http://<NAS_IP>:8787/nav/
```

要点：

- **`BASE_PATH` 保持 `/nav`**，前端就是按这个打包的
- 直接开 `http://<NAS_IP>:8787/` 也能用——路由会自动跳到 `/nav/`
- 登录、改密码、凭据加密、背景图全都照常，不依赖 nginx
- cookie 不会带 `Secure`（没有 TLS），所以 HTTP 下登录正常
- ⚠️ 8787 端口会暴露给整个局域网。导航页本身对访客公开，账号密码仍需登录才可见
- ⚠️ 别在路由器上给 8787 做公网端口转发，除非你确认要公开

### 公网远程访问

绿联 UGOS 的「远程访问」（`*.ugdocker.link`）是**域名到容器端口的直连隧道**，
不经过 nginx，而且实测**不通 `/nav/` 这类子路径**——前端 JS 加载不到，页面直接黑屏。

所以走隧道只有一条路：把镜像按**根路径**重新打包。

```bash
# 构建时改成根路径
docker buildx build --platform linux/arm64 --build-arg VITE_BASE_PATH=/ \
  -f server/Dockerfile -t home-nav:latest --output type=docker,dest=dist/hn-oci.tar .
```

同时 `.env` 里 `BASE_PATH=` 留空（不能是 `/nav`），否则后端和前端对不上。

这样 `https://<隧道域名>/` 直接可用，代价是不能再挂在 `/nav/` 子路径下。

> 想要「公网 + 子路径 + HTTPS」，还是得走 nginx（或绿联自带的反向代理功能）。

## 3. 验证

```bash
curl http://127.0.0.1:8787/api/health          # 应返回 {"ok":true,...}
curl -I http://NAS_IP:8787/nav/                 # 应返回 200
```

浏览器打开 `http://<NAS_IP>:8787/nav/`，用 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 登录
`http://<NAS_IP>:8787/nav/login`，进管理页 `http://<NAS_IP>:8787/nav/admin` 添加条目。

## 4. 备份与恢复

数据全在卷 `home-nav-data` 里。最简单的备份方式是直接备份这个卷：

```bash
docker run --rm -v home-nav-data:/data -v /volume1/docker/backups:/backup \
  alpine tar czf /backup/home-nav-data-$(date +%Y%m%d-%H%M%S).tar.gz -C /data .
```

恢复：

```bash
docker run --rm -v home-nav-data:/data -v /volume1/docker/backups:/backup \
  alpine sh -c "cd /data && tar xzf /backup/home-nav-data-20260101-120000.tar.gz"
```

也可以把 `deploy/backup.sh` / `deploy/restore.sh` 拷进容器里跑 SQLite 在线备份。

## 5. 常见问题

**启动报 `SqliteError: unable to open database file` / `SQLITE_CANTOPEN`**

容器内应用以 `node` 用户（uid 1000）运行，但 `/app/data` 是从宿主机挂进来的目录。
挂载目录的属主通常是 `root:root` 755，`node` 没有写权限，SQLite 就打不开库文件。

现在的镜像自带 entrypoint，会在启动时自动把数据目录属主改成 `node`，
日志里会出现这一行就是正常的：

```
[home-nav] 数据目录属主已修正为 node: 1000:1000 755
```

如果日志里是「警告：无法修改 … 的属主」，说明改不了（旧镜像没有 entrypoint，
或者目录被挂成了只读），手动修一次：

```bash
sudo chown -R 1000:1000 /volume1/docker/home-nav/data
docker compose restart
```

诊断命令：

```bash
docker exec home-nav ls -ldn /app/data    # 属主应该是 1000 1000
docker exec home-nav id                   # 应用进程本身仍是 node
```

**导入报架构不匹配 / `exec format error`**
镜像架构与 NAS 不一致。本镜像为 `linux/arm64`，NAS 需为 ARM64（群晖 `uname -m` 输出 `aarch64`）。若是 x86_64 NAS，用下面命令重打一个 amd64 镜像：

```bash
docker buildx build --platform linux/amd64 --build-arg VITE_BASE_PATH=/nav/ \
  -f server/Dockerfile -t home-nav:latest --load .
```

**页面能开但样式全丢 / 资源 404**
说明访问路径与镜像里的前端基准不一致。本镜像前端按 `/nav/` 打包，请用 `http://<NAS_IP>:8787/nav/` 访问，不要直接开根路径 `http://<NAS_IP>:8787/`。

**换了子路径（如 `/home/`）**
`/nav/` 是构建期固化的，改子路径必须重新构建镜像，并同步改 `.env` 的 `BASE_PATH`。

**复制按钮没反应**
浏览器只在 HTTPS 或 localhost 下提供剪贴板 API，局域网 HTTP 会退回 `execCommand`，个别浏览器仍会失败，手动选中复制即可，或给 NAS 配 HTTPS。

**`MASTER_KEY` 变了之后密码显示为空**
预期行为：旧数据用旧密钥加密。从备份恢复旧密钥，或重新填写密码。

## 6. 自己重新构建这个 tar

代码更新后，重新生成 NAS 可导入的镜像文件。**一条命令搞定**（构建 → 转格式 → 自检）：

```bash
./deploy/build-image.sh            # ARM64 的 NAS（默认）
./deploy/build-image.sh amd64      # x86_64 的 NAS
```

产物在 `dist/`：

| 文件 | 用途 |
|---|---|
| `home-nav-<arch>-oci.tar` | OCI layout 中间产物，不用传 NAS |
| `home-nav-<arch>-latest.tar` | **legacy docker archive，传这个** |

### 手动三步（想自己控制时用）

```bash
# 1. 构建（arm64；NAS 是 x86_64 就把 --platform 改成 linux/amd64）
docker buildx build --platform linux/arm64 --build-arg VITE_BASE_PATH=/nav/ \
  -f server/Dockerfile -t home-nav:latest --output type=docker,dest=dist/home-nav-arm64-oci.tar .

# 2. 转成 legacy docker archive（Docker Desktop 29 导出的其实是 OCI 格式，
#    群晖 / 威联通的 docker load 不认，必须转）
python3 deploy/oci-to-docker-archive.py \
  dist/home-nav-arm64-oci.tar dist/home-nav-arm64-latest.tar home-nav:latest

# 3. 自检：本地加载一遍，确认没问题再传 NAS
docker rmi home-nav:latest
docker load -i dist/home-nav-arm64-latest.tar
docker images home-nav
```

> ⚠️ `VITE_BASE_PATH=/nav/` 是**构建期**固化的。前端资源路径和路由基准都由它决定，
> 改了环境变量不重新构建是不生效的。
>
> ⚠️ 打包只影响镜像里的程序，**NAS 上的 `MASTER_KEY` 不要动**——
> 换密钥会让已保存的账号密码全部解不开。更新镜像前先备份数据卷。

第 2 步的脚本会解压每一层、校验层摘要与镜像 config 里的 `diff_ids` 是否一致，
不一致会直接报错，避免产出一个 NAS 导不进去的坏文件。

> 如果 NAS 是 x86_64，把上面两条命令里的 `linux/arm64` 都换成 `linux/amd64` 即可，
> 转换脚本默认按 `linux/arm64` 找清单，可以用第 4 个参数指定平台。

### 传 NAS 前先确认格式

NAS 端（群晖 / 威联通）的 `docker load` 只认 **legacy docker archive** 格式，
而 Docker Desktop 25 以上默认启用 containerd 存储，`docker save` 导出的是 **OCI 格式**。
两者结构不同，OCI 的 tar 直接传上去会导入失败。

一条命令判断你手上是哪种：

```bash
tar -tf dist/home-nav-arm64-latest.tar | grep -v '^blobs/'
```

| 输出 | 格式 | 能否直接导入 NAS |
|---|---|---|
| `manifest.json` + `<sha>.json` + `<sha>/layer.tar` + `repositories` | legacy | ✅ 可以 |
| `index.json` + `oci-layout` + `blobs/` | OCI | ❌ 不行，必须转 |

```
legacy（群晖要这个）                  OCI（Docker Desktop 默认给这个）
├── manifest.json                     ├── index.json
├── repositories                      ├── manifest.json
├── <config-sha>.json                 ├── oci-layout
└── <layer-sha>/layer.tar             └── blobs/sha256/<digest>   ← 压缩的层
```

关键差别在 `manifest.json` 里的路径：legacy 指向 `<digest>.json` / `<digest>/layer.tar`，
OCI 指向 `blobs/sha256/<digest>`。老版本 Docker 按 legacy 路径去找文件，自然找不到。

> 如果 NAS 上的 `docker version --format '{{.Server.Version}}'` 显示 **25.0 以上**，
> 那它也认 OCI 格式，直接 `docker save` 就行，不需要转换。
