## Home-Nav 镜像

个人私有云导航页的预构建 Docker 镜像。

| 资产 | 架构 | 适用 |
|---|---|---|
| `home-nav-arm64-latest.tar` | linux/arm64 | ARM64 NAS（群晖 DS923+/DS224+、威联通 ARM 机型等） |
| `home-nav-amd64-latest.tar` | linux/amd64 | x86_64 NAS（群晖 DS920+/DS223+ 等） |

两个文件都是 **legacy docker archive** 格式，群晖 Container Manager / 威联通 Container Station
可以直接导入。导入前可以自检格式：

```bash
tar -tf home-nav-arm64-latest.tar | grep -v '^blobs/'
# 看到 manifest.json + <sha>.json + <sha>/layer.tar 就是对的
```

### 导入

群晖：**Container Manager → 镜像 → 导入** → 选择 tar → 确认
威联通：**Container Station → 镜像 → 导入** → 选择 tar

### 创建容器

镜像里 Node 同时托管前端静态资源和 API，**nginx 不是运行依赖**。
不挂 nginx 直接用容器端口即可：

- `BASE_PATH=/nav`，浏览器访问 `http://<NAS_IP>:8787/nav/`
- 把 compose 里的端口绑定改成 `0.0.0.0:8787:8787`（默认的 `127.0.0.1` 局域网访问不到）

完整步骤见仓库里的 `deploy/NAS-DEPLOY.md`。

### 注意

- 前端子路径 `/nav/` 是**构建期固化**在镜像里的，改子路径必须重新构建
- 镜像里不带 `MASTER_KEY`，它由容器环境变量提供，部署时自己设置并妥善保管
