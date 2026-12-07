#!/usr/bin/env bash
# ============================================================
# Home-Nav 数据恢复
# 用法： bash deploy/restore.sh backups/home-nav-20260101-120000.db
# ============================================================
set -euo pipefail

CONTAINER="${CONTAINER:-home-nav}"
SOURCE="${1:-}"

if [ -z "$SOURCE" ] || [ ! -f "$SOURCE" ]; then
  echo "用法：bash deploy/restore.sh <备份文件路径>" >&2
  exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "找不到容器 $CONTAINER" >&2
  exit 1
fi

echo "停止容器 $CONTAINER ..."
docker stop "$CONTAINER" >/dev/null

# 覆盖数据卷里的数据库文件（连同 WAL / SHM 一起清掉，避免残留旧数据）
docker cp "$SOURCE" "$CONTAINER:/app/data/home-nav.db"
docker start "$CONTAINER" >/dev/null

echo "恢复完成，已重新启动容器。请确认导航条目是否完整。"
