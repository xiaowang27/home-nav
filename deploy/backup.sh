#!/usr/bin/env bash
# ============================================================
# Home-Nav 数据备份
# 在备份目录生成一份 SQLite 单文件副本（含全部条目与加密后的凭据）
# 用法： bash deploy/backup.sh
# ============================================================
set -euo pipefail

CONTAINER="${CONTAINER:-home-nav}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${KEEP:-30}"
STAMP="$(date +%Y%m%d-%H%M%S)"

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "找不到容器 ${CONTAINER}（可用 CONTAINER=xxx 指定）" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

# 1. 在容器内用 SQLite 在线备份接口生成一致性快照
docker exec "$CONTAINER" node -e "
const Database = require('better-sqlite3');
const db = new Database('/app/data/home-nav.db');
db.backup('/app/data/backup-${STAMP}.db')
  .then(() => { db.close(); console.log('容器内快照完成'); })
  .catch((e) => { console.error(e.message); process.exit(1); });
"

# 2. 拷贝到宿主机备份目录
docker cp "$CONTAINER:/app/data/backup-${STAMP}.db" "$BACKUP_DIR/home-nav-${STAMP}.db"

# 3. 清理容器内临时文件
docker exec "$CONTAINER" rm -f "/app/data/backup-${STAMP}.db"

echo "备份完成：$BACKUP_DIR/home-nav-${STAMP}.db"

# 4. 只保留最近 KEEP 份
ls -1t "$BACKUP_DIR"/home-nav-*.db 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  echo "清理旧备份：$old"
  rm -f "$old"
done

echo "提醒：备份文件里的凭据仍是加密状态，解密依赖 .env 中的 MASTER_KEY，请一并保管好。"
