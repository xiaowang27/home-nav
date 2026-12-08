#!/usr/bin/env bash
# ============================================================
# Home-Nav 本地开发：一键启动前后端
#
#   ./dev.sh
#
# 首次运行会自动生成 server/.env（含随机 MASTER_KEY）与 web/.env，
# 之后直接复用；两个文件都已在 .gitignore 中，不会被提交。
# ============================================================
set -euo pipefail
cd "$(dirname "$0")"

info() { printf '\033[36m[home-nav]\033[0m %s\n' "$1"; }
die()  { printf '\033[31m[home-nav]\033[0m %s\n' "$1" >&2; exit 1; }

command -v node    >/dev/null 2>&1 || die "需要 Node.js 20 或更高版本"
command -v openssl >/dev/null 2>&1 || die "需要 openssl（用于生成 MASTER_KEY）"

# ---------- 后端环境变量 ----------
if [ ! -f server/.env ]; then
  umask 077
  if [ -f server/data/home-nav.db ]; then
    # 已有数据：MASTER_KEY 必须和当初一致，否则里面的密码解不开
    info "检测到已有数据 server/data/home-nav.db"
    info "请把当初使用的 MASTER_KEY 填进 server/.env 的 MASTER_KEY= 一行"
    info "（已经生成模板，MASTER_KEY 留空；填好后 MASTER_KEY 必须是 64 位十六进制）"
    {
      echo "# 本地开发配置（已在 .gitignore 中，不会提交）"
      echo "# 注意：这里必须填当初创建数据时用的那把 MASTER_KEY，否则已保存的密码解不开"
      echo "MASTER_KEY="
      echo "ADMIN_USERNAME=admin"
      echo "ADMIN_PASSWORD=dev123456"
      echo "BASE_PATH=/nav"
      echo "PORT=8787"
      echo "DATA_DIR=./data"
    } > server/.env
  else
    info "首次运行，生成 server/.env …"
    {
      echo "# 本地开发配置（已在 .gitignore 中，不会提交）"
      echo "MASTER_KEY=$(openssl rand -hex 32)"
      echo "ADMIN_USERNAME=admin"
      echo "ADMIN_PASSWORD=dev123456"
      echo "BASE_PATH=/nav"
      echo "PORT=8787"
      echo "DATA_DIR=./data"
    } > server/.env
    info "已生成 server/.env，初始密码 dev123456（登录后可在「管理 → 账户」改）"
  fi
else
  info "复用已有的 server/.env"
fi

# ---------- 前端环境变量 ----------
if [ ! -f web/.env ]; then
  printf 'VITE_BASE_PATH=/nav/\n' > web/.env
  info "已生成 web/.env（VITE_BASE_PATH=/nav/）"
else
  info "复用已有的 web/.env"
fi

# ---------- 依赖 ----------
if [ ! -d server/node_modules ]; then
  info "安装后端依赖 …"
  (cd server && npm install)
fi
if [ ! -d web/node_modules ]; then
  info "安装前端依赖 …"
  (cd web && npm install)
fi

cleanup() {
  jobs -p | xargs -r kill 2>/dev/null || true
}
trap cleanup EXIT INT TERM

info "后端 → http://127.0.0.1:8787/nav/  (http://127.0.0.1:8787/nav/api/health 可探活)"
(cd server && npm run dev) &

info "前端 → http://127.0.0.1:5273/nav/  (Vite 已把 /nav/api 代理到后端)"
(cd web && npm run dev) &

echo
info "两个服务都已启动，按 Ctrl+C 一起停止"
wait
