import { randomToken, sha256 } from './crypto.js';
import { config } from './config.js';

/** 解析 Cookie 请求头 */
export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function getSessionToken(req) {
  return parseCookies(req.headers.cookie)[config.cookieName] || '';
}

/** 建立会话，返回明文令牌（只在这一刻存在，库里存的是 sha256） */
export function createSession(db, userId, userAgent = '') {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + config.sessionTtlDays * 86400 * 1000);
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, user_agent, expires_at) VALUES (?, ?, ?, ?)`
  ).run(sha256(token), userId, String(userAgent).slice(0, 255), expiresAt.toISOString());
  return { token, expiresAt };
}

/** 通过令牌找用户，令牌过期或不存在返回 null */
export function getUserBySession(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.role, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`
    )
    .get(sha256(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(sha256(token));
    return null;
  }
  return { id: row.id, username: row.username, role: row.role };
}

export function destroySession(db, token) {
  if (!token) return;
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(sha256(token));
}

export function purgeExpiredSessions(db) {
  db.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`).run();
}

/** 写会话 Cookie；Cookie 路径跟随 BASE_PATH，保证 /nav/ 下可用 */
export function setSessionCookie(req, res, token, expiresAt) {
  const parts = [
    `${config.cookieName}=${encodeURIComponent(token)}`,
    `Path=${config.basePath || '/'}`,
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000))}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  const parts = [
    `${config.cookieName}=`,
    `Path=${config.basePath || '/'}`,
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

/** 反代后面看不到 TLS，所以要读 X-Forwarded-Proto */
export function isSecureRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (proto) return proto === 'https';
  return Boolean(req.secure);
}

/** Express 中间件：解析当前登录用户 */
export function attachUser(db) {
  return (req, res, next) => {
    req.user = getUserBySession(db, getSessionToken(req));
    next();
  };
}

/** Express 中间件：必须登录 */
export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'unauthenticated', message: '需要登录' });
  next();
}
