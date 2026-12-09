#!/usr/bin/env bash
# ============================================================
# Home-Nav 发布镜像到 GitHub Release
#
#   GITHUB_TOKEN=xxx TAG=v1.0.0 ./deploy/publish-release.sh
#
# 不依赖 gh CLI，只用 curl + GitHub API。
# 代理默认走本机 7897，没有代理就设 PROXY= 空
#
# 流程：创建 tag → 创建 release → 上传 dist/ 里的镜像 tar
# ============================================================
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${REPO:-xiaowang27/home-nav}"
TAG="${TAG:-v1.0.0}"
PROXY="${PROXY-http://127.0.0.1:7897}"
API="https://api.github.com"
UPLOAD_API="https://uploads.github.com"

: "${GITHUB_TOKEN:?请先设置 GITHUB_TOKEN 环境变量}"

CURL=(curl -sS --fail-with-body --retry 3 --retry-delay 2
      -H "Accept: application/vnd.github+json"
      -H "X-GitHub-Api-Version: 2022-11-28")
if [ -n "$PROXY" ]; then
  CURL+=(-x "$PROXY")
fi

# Authorization 走 fd 3，不出现在进程参数里（ps 看不到 token）。
# 每次请求都要重建 fd —— 管道读一次就 EOF 了。
api() {
  exec 3< <(printf '%s\n' "Authorization: Bearer $GITHUB_TOKEN")
  "${CURL[@]}" --header @/dev/fd/3 "$@"
}

# ---------- 1. tag ----------
SHA=$(git rev-parse HEAD)
echo "==> 1/3 检查/创建 tag ${TAG}（指向 ${SHA}）"

if git -c "http.proxy=$PROXY" ls-remote --exit-code --tags \
     "https://github.com/$REPO.git" "refs/tags/$TAG" >/dev/null 2>&1; then
  echo "    tag 已存在，跳过创建"
else
  BODY=$(printf '{"ref":"refs/tags/%s","sha":"%s"}' "$TAG" "$SHA")
  api -X POST -H "Content-Type: application/json" -d "$BODY" \
    "$API/repos/$REPO/git/refs" >/dev/null
  echo "    tag 已创建"
fi

# ---------- 2. release ----------
echo "==> 2/3 创建 release ${TAG}"
RELEASE_ID=$(api "$API/repos/$REPO/releases/tags/$TAG" 2>/dev/null | jq -r '.id // empty' || true)

if [ -n "$RELEASE_ID" ]; then
  echo "    release 已存在（id=${RELEASE_ID}），复用"
else
  NOTES=$(cat <<'EOF'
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
EOF
)

  BODY=$(jq -n --arg tag "$TAG" --arg name "Home-Nav $TAG" --arg body "$NOTES" \
    '{tag_name:$tag, name:$name, body:$body, draft:false, prerelease:false}')
  RELEASE_ID=$(api -X POST -H "Content-Type: application/json" -d "$BODY" \
    "$API/repos/$REPO/releases" | jq -r '.id')
  echo "    release 已创建（id=${RELEASE_ID}）"
fi

# ---------- 3. 上传资产 ----------
echo "==> 3/3 上传镜像"
shopt -s nullglob
ASSETS=(dist/home-nav-*-latest.tar)
if [ ${#ASSETS[@]} -eq 0 ]; then
  echo "    dist/ 里没有 home-nav-*-latest.tar，先跑 ./deploy/build-image.sh" >&2
  exit 1
fi

for f in "${ASSETS[@]}"; do
  name=$(basename "$f")
  # 已存在的同名资产先删掉，否则上传会报 422
  asset_id=$(api "$API/repos/$REPO/releases/$RELEASE_ID/assets" \
    | jq -r --arg n "$name" '.[] | select(.name==$n) | .id' | head -1)
  if [ -n "$asset_id" ]; then
    echo "    删除已有资产 $name"
    api -X DELETE "$API/repos/$REPO/releases/$RELEASE_ID/assets/$asset_id" >/dev/null
  fi

  echo "    上传 $name ($(du -h "$f" | cut -f1))"
  api -X POST -H "Content-Type: application/octet-stream" \
    --progress-bar --data-binary "@$f" \
    "$UPLOAD_API/repos/$REPO/releases/$RELEASE_ID/assets?name=$name" \
    | jq -r '"    已上传：\(.name) (\(.size) 字节)"'
done

echo
echo "完成：https://github.com/$REPO/releases/tag/$TAG"
