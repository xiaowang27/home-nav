#!/bin/sh
# ============================================================
# Home-Nav 容器入口脚本
#
# 为什么要用 root 启动再降权：
#   数据目录 /app/data 通常是 bind mount 或命名卷挂进来的，
#   宿主上的属主往往是 root:root 755。镜像里的 node 用户（uid 1000）
#   对这种目录没有写权限，SQLite 就会报 SQLITE_CANTOPEN：
#       SqliteError: unable to open database file
#
#   所以这里以 root 进来，先把数据目录的属主修正成 node，
#   再用 setpriv 降权到 node 执行真正的应用进程。
#   应用本身仍然以非 root 身份运行。
# ============================================================
set -e

DATA_DIR="${DATA_DIR:-/app/data}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"

  if chown -R node:node "$DATA_DIR" 2>/dev/null; then
    echo "[home-nav] 数据目录属主已修正为 node: $(stat -c '%u:%g %a' "$DATA_DIR" 2>/dev/null || echo '未知')"
  else
    echo "[home-nav] 警告：无法修改 $DATA_DIR 的属主。若出现 SQLITE_CANTOPEN，请在宿主机执行："
    echo "[home-nav]   sudo chown -R 1000:1000 <你的挂载目录>"
  fi

  # 降权到 node 执行后续命令（CMD）
  exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all -- "$@"
fi

# 已经是非 root，直接执行
exec "$@"
