#!/usr/bin/env bash
# ============================================================
# Home-Nav 手动打包镜像（本地构建 → 导出 tar → 供 NAS 导入）
#
#   ./deploy/build-image.sh            # 默认 arm64（群晖 DS923+ / 威联通等 ARM64）
#   ./deploy/build-image.sh amd64      # x86_64 的 NAS
#
# 产物：
#   dist/home-nav-<arch>-oci.tar      OCI layout（中间产物）
#   dist/home-nav-<arch>-latest.tar   legacy docker archive（这个才是给 NAS 的）
#
# NAS 端的导入与创建容器见 deploy/NAS-DEPLOY.md
# ============================================================
set -euo pipefail
cd "$(dirname "$0")/.."

# 前置检查：中文标点紧跟 $VAR 会被 bash 当成变量名的一部分，
# 配合 set -u 直接报 "unbound variable"。先扫一遍，别带着这种错误去发布。
bash deploy/lint-shell-vars.sh

ARCH="${1:-arm64}"
case "$ARCH" in
  arm64) PLATFORM="linux/arm64" ;;
  amd64) PLATFORM="linux/amd64" ;;
  *) echo "用法: $0 [arm64|amd64]" >&2; exit 1 ;;
esac

command -v docker  >/dev/null 2>&1 || { echo "需要 docker" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "需要 python3" >&2; exit 1; }
docker buildx version >/dev/null 2>&1 || {
  echo "需要 buildx：docker buildx version 看看有没有；没有就 docker buildx create --use" >&2
  exit 1
}

DIST="dist"
OCI="$DIST/home-nav-${ARCH}-oci.tar"
OUT="$DIST/home-nav-${ARCH}-latest.tar"
mkdir -p "$DIST"

echo "==> 1/3 构建镜像（${PLATFORM}）"
echo "    注意：VITE_BASE_PATH 是构建期固化的，改子路径必须重新构建"
docker buildx build \
  --platform "$PLATFORM" \
  --build-arg VITE_BASE_PATH=/nav/ \
  -f server/Dockerfile \
  -t home-nav:latest \
  --output "type=docker,dest=$OCI" .

echo "==> 2/3 转成 legacy docker archive"
echo "    （Docker Desktop 29 导出的是 OCI 格式，群晖/威联通的 docker load 不认）"
python3 deploy/oci-to-docker-archive.py "$OCI" "$OUT" home-nav:latest "$PLATFORM"

echo "==> 3/3 本地自检（加载一遍确认没坏，再传 NAS）"
docker rmi -f home-nav:latest >/dev/null 2>&1 || true
docker load -i "$OUT"
docker images home-nav

echo
echo "完成。把这个文件传到 NAS 导入即可："
ls -lh "$OUT"
echo
echo "  NAS 导入：Container Manager → 镜像 → 导入 → 选 $(basename "$OUT")"
echo "  容器创建：按 deploy/NAS-DEPLOY.md 的第 2 节"
