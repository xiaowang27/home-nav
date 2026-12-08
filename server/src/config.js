import path from 'node:path';
import { loadEnvFile } from './loadEnv.js';

// 先把 .env 读进 process.env，这样下面读到的都是最终值
loadEnvFile();

/** 把 BASE_PATH 规整成 /nav 这种形式（无尾斜杠，根路径为空串） */
function normalizeBasePath(input) {
  let p = String(input ?? '/nav').trim();
  // 兼容 './nav'、'nav' 这类写法：少个斜杠会生成 '/./nav' 这种
  // 永远匹配不上的路径，表现为路由 404 + Cookie Path 对不上导致登录态丢失
  p = p.replace(/^\.\//, '');
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/+$/, '');
  return p === '/' ? '' : p;
}

/** MASTER_KEY 支持 64 位十六进制，或 base64 编码的 32 字节 */
function parseMasterKey(raw) {
  if (!raw) return null;
  const value = String(raw).trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');
  try {
    const buf = Buffer.from(value, 'base64');
    if (buf.length === 32) return buf;
  } catch {
    /* ignore */
  }
  return null;
}

const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));

const rawBasePath = String(process.env.BASE_PATH ?? '/nav').trim();
const basePath = normalizeBasePath(rawBasePath);

// 原始写法不规范时提醒一句，免得排查时看不出真实生效值
if (rawBasePath && rawBasePath !== basePath && rawBasePath !== `${basePath}/`) {
  console.warn(
    `[home-nav] BASE_PATH=${JSON.stringify(rawBasePath)} 已规范化为 ${JSON.stringify(basePath || '/')}`
  );
}

export const config = {
  port: Number(process.env.PORT || 8787),
  /** 前端挂载的子路径，例如 /nav；后端会同时兼容带前缀与不带前缀的请求 */
  basePath,
  dataDir,
  dbFile: process.env.DB_FILE || path.join(dataDir, 'home-nav.db'),
  // 必须是绝对路径：res.sendFile() 不接受相对路径，否则前端路由（/nav/admin 等）会直接 500
  staticDir: path.resolve(process.env.STATIC_DIR || path.join(process.cwd(), 'public')),
  masterKey: parseMasterKey(process.env.MASTER_KEY),
  adminUsername: String(process.env.ADMIN_USERNAME || 'admin').trim(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 30),
  cookieName: 'hn_session',
  nodeEnv: process.env.NODE_ENV || 'development',
  trustProxy: process.env.TRUST_PROXY !== 'false',
};

export function assertConfig() {
  if (!config.masterKey) {
    throw new Error(
      'MASTER_KEY 未设置或格式不正确。需要 64 位十六进制字符串，或 base64 编码的 32 字节密钥（可用 openssl rand -hex 32 生成）。'
    );
  }
  if (config.basePath.includes('..')) {
    throw new Error(`BASE_PATH 不能包含 ".."，当前值：${config.basePath}`);
  }
}
