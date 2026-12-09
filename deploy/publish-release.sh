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

# 前置检查：中文标点紧跟 $VAR 会被 bash 当成变量名的一部分，
# 配合 set -u 直接报 "unbound variable"。先扫一遍，别带着这种错误去发布。
bash deploy/lint-shell-vars.sh

REPO="${REPO:-xiaowang27/home-nav}"
TAG="${TAG:-v1.0.0}"
PROXY="${PROXY-http://127.0.0.1:7897}"
API="https://api.github.com"
UPLOAD_API="https://uploads.github.com"

: "${GITHUB_TOKEN:?请先设置 GITHUB_TOKEN 环境变量}"

CURL=(curl -sS --fail-with-body
      -H "Accept: application/vnd.github+json"
      -H "X-GitHub-Api-Version: 2022-11-28"
      # 上传大文件时强制 HTTP/1.1：HTTP/2 下长 POST 容易被代理或 GitHub
      # 直接重置，报 408 Request Timeout
      --http1.1
      --connect-timeout 30
      # 一旦速度掉到 10KB/s 以下持续 60 秒就中断，交给重试逻辑
      --speed-limit 10240 --speed-time 60)
# ⚠️ 这里绝对不能加 curl 自己的 --retry！
# Authorization 头是通过 fd 3（一次性管道）喂给 curl 的，管道读完就 EOF。
# curl 内部重试时会重读这个 fd，读到的是空 → 认证头消失 → 重试变成匿名请求
# → GitHub 对私有仓库资源返回 404，看起来像"文件不存在"，其实是没带 token。
# 所以重试全部交给脚本层做（api() 每次调用都会重建 fd 3）。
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

# 上传用两种传输模式轮换：
#   A = 强制 HTTP/1.1 + 禁用 Expect（大 POST 走 h2 容易被代理重置）
#   B = 保持默认协商（h2）+ 不动 Expect
# 哪个能用就用哪个。curl 失败时把响应体打出来，方便判断是权限还是网络问题。
upload_asset() {
  local file="$1" name="$2" mode="$3"
  local resp rc
  resp=$(mktemp)
  if [ "$mode" = "A" ]; then
    api -X POST -H "Content-Type: application/octet-stream" -H "Expect:" \
        --http1.1 --progress-bar --data-binary "@$file" \
        "$UPLOAD_API/repos/$REPO/releases/$RELEASE_ID/assets?name=$name" > "$resp" || true
  else
    api -X POST -H "Content-Type: application/octet-stream" \
        --progress-bar --data-binary "@$file" \
        "$UPLOAD_API/repos/$REPO/releases/$RELEASE_ID/assets?name=$name" > "$resp" || true
  fi

  if jq -e '.id' < "$resp" >/dev/null 2>&1; then
    cat "$resp"
    rm -f "$resp"
    return 0
  fi

  # 把 GitHub 的原始错误打出来，否则只看到 curl 22 没法判断原因
  echo "    [模式 $mode 失败] GitHub 响应：$(head -c 400 "$resp")" >&2
  rm -f "$resp"
  return 1
}

# 清掉历次运行遗留的探针资产
for pn in default.probe hn-upload-probe.bin .probe; do
  pid=$(api "$API/repos/$REPO/releases/$RELEASE_ID/assets" \
    | jq -r --arg n "$pn" '.[] | select(.name==$n) | .id // empty' | head -1)
  if [ -n "$pid" ]; then
    echo "    清理遗留探针 $pn"
    api -X DELETE "$API/repos/$REPO/releases/assets/$pid" >/dev/null 2>&1 || true
  fi
done

# 通道预检：先传 1KB 探针，确认 uploads API 通了再传几百 MB，
# 免得干等一分钟才发现通道不通。
# 探针失败只警告不中断 —— 探针名/大小可能才是问题，真实文件未必传不了。
echo "    预检上传通道"
PROBE=$(mktemp)
printf 'home-nav release upload probe\n' > "$PROBE"
probe_ok=0
for mode in A B; do
  pid=$(upload_asset "$PROBE" "hn-upload-probe.bin" "$mode" | jq -r '.id // empty' 2>/dev/null || true)
  if [ -n "$pid" ]; then
    api -X DELETE "$API/repos/$REPO/releases/assets/$pid" >/dev/null 2>&1 || true
    probe_ok=1
    echo "    通道正常（模式 ${mode}）"
    break
  fi
done
rm -f "$PROBE"
if [ "$probe_ok" -ne 1 ]; then
  echo "    预检未通过，但继续尝试上传真实文件（探针本身可能才是问题）"
fi

for f in "${ASSETS[@]}"; do
  name=$(basename "$f")
  echo "    上传 $name ($(du -h "$f" | cut -f1))"

  # 重试全部在脚本层做（不能交给 curl --retry，见上方说明）：
  # 每轮都是一次全新的完整请求，Authorization 头由 api() 重建；
  # 重试前先清掉可能残留的同名资产，避免 422 already_exists
  uploaded=0
  for attempt in 1 2 3; do
    asset_id=$(api "$API/repos/$REPO/releases/$RELEASE_ID/assets" \
      | jq -r --arg n "$name" '.[] | select(.name==$n) | .id // empty' | head -1)
    if [ -n "$asset_id" ]; then
      echo "    清理上一轮的残留资产"
      api -X DELETE "$API/repos/$REPO/releases/assets/$asset_id" >/dev/null || true
    fi

    for mode in A B; do
      if upload_asset "$f" "$name" "$mode" | jq -e '.id' >/dev/null 2>&1; then
        uploaded=1
        echo "    上传成功（模式 ${mode}）"
        break
      fi
    done
    [ "$uploaded" -eq 1 ] && break

    echo "    第 ${attempt} 轮失败，10 秒后重试"
    sleep 10
  done

  if [ "$uploaded" -ne 1 ]; then
    echo "    $name 上传失败，可单独重试这个文件" >&2
    exit 1
  fi
done

# ---------- 4. 校验 ----------
# curl 退出码 0 不代表资产真的在（可能 301 到别的后端），
# 必须重新查 API，确认 state=uploaded 且大小一致。
# GitHub 收完 body 后，资产状态会先变成 starter，再由后台转成 uploaded，
# 大文件这一步要等一会儿，所以这里轮询而不是查一次就下结论。
echo
echo "==> 校验上传结果"
for f in "${ASSETS[@]}"; do
  name=$(basename "$f")
  want=$(wc -c < "$f" | tr -d ' ')
  state=""
  size=""
  for attempt in $(seq 1 24); do
    got=$(api "$API/repos/$REPO/releases/$RELEASE_ID/assets" \
      | jq -r --arg n "$name" '.[] | select(.name==$n) | "\(.state) \(.size)"' | head -1)
    state=$(printf '%s' "$got" | cut -d' ' -f1)
    size=$(printf '%s' "$got" | cut -d' ' -f2)
    if [ "$state" = "uploaded" ] && [ "$size" = "$want" ]; then
      break
    fi
    [ "$attempt" = "1" ] && echo "    状态=$state 等待 GitHub 处理..."
    sleep 5
  done
  if [ "$state" = "uploaded" ] && [ "$size" = "$want" ]; then
    printf "    OK   %-32s %s 字节\n" "$name" "$size"
  else
    printf "    不符 %-32s state=%s size=%s (期望 %s)\n" "$name" "$state" "$size" "$want" >&2
    exit 1
  fi
done

echo
echo "完成：https://github.com/$REPO/releases/tag/$TAG"
