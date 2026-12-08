import express from 'express';
import { config } from './config.js';
import { decryptJson, encryptJson, hashPassword, verifyPassword } from './crypto.js';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  getSessionToken,
  requireAuth,
  setSessionCookie,
} from './auth.js';
import {
  fetchFavicon,
  MAX_ICON_BYTES,
  mimeOfFile,
  resolveIconFile,
  saveIcon,
  sniffMime,
} from './icons.js';
import {
  MAX_BACKGROUND_BYTES,
  resolveBackgroundFile,
  saveBackground,
} from './backgrounds.js';

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function normalizeUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) return value;
  if (value.startsWith('//')) return `http:${value}`;
  return `http://${value}`;
}

function normalizeTags(raw) {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => String(t).trim())
      .filter(Boolean)
      .slice(0, 12)
      .join(',');
  }
  return String(raw || '')
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12)
    .join(',');
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function parseSecret(account, password) {
  const acc = String(account || '').trim();
  const pwd = String(password || '');
  if (!acc && !pwd) return null;
  return encryptJson(config.masterKey, { account: acc, password: pwd });
}

function serializeEntry(row, includeSecret) {
  const item = {
    id: row.id,
    categoryId: row.category_id ?? null,
    categoryName: row.category_name ?? null,
    title: row.title,
    url: row.url,
    description: row.description || '',
    icon: row.icon || '',
    tags: row.tags ? String(row.tags).split(',').filter(Boolean) : [],
    sortOrder: row.sort_order,
    hasSecret: Boolean(row.secret),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (includeSecret && row.secret) {
    try {
      const secret = decryptJson(config.masterKey, row.secret) || {};
      item.account = secret.account || '';
      item.password = secret.password || '';
    } catch (err) {
      console.error('[home-nav] 解密凭据失败:', err.message);
      item.account = '';
      item.password = '';
    }
  }
  return item;
}

function serializeCategory(row) {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order,
    count: row.count ?? 0,
  };
}

const ENTRY_SELECT = `
  SELECT e.*, c.name AS category_name
    FROM entries e
    LEFT JOIN categories c ON c.id = e.category_id`;

/* ------------------------------------------------------------------ */
/* 路由                                                                */
/* ------------------------------------------------------------------ */

export function createApiRouter(db) {
  const router = express.Router();

  /* ---------------- 健康检查 ---------------- */
  router.get('/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  /* ---------------- 认证 ---------------- */
  router.post('/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'bad_request', message: '请填写用户名和密码' });
    }
    const user = db.prepare(`SELECT * FROM users WHERE username = ?`).get(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: '用户名或密码不正确' });
    }
    const { token, expiresAt } = createSession(db, user.id, req.headers['user-agent'] || '');
    setSessionCookie(req, res, token, expiresAt);
    res.json({ user: { id: user.id, username: user.username, role: user.role } });
  });

  router.post('/auth/logout', (req, res) => {
    destroySession(db, getSessionToken(req));
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'unauthenticated', message: '未登录' });
    res.json({ user: req.user });
  });

  router.patch('/auth/password', requireAuth, (req, res) => {
    const current = String(req.body?.currentPassword || '');
    const next = String(req.body?.newPassword || '');
    if (next.length < 6) {
      return res.status(400).json({ error: 'bad_request', message: '新密码至少 6 位' });
    }
    const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.user.id);
    if (!user || !verifyPassword(current, user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: '当前密码不正确' });
    }
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(next), user.id);
    res.json({ ok: true });
  });

  /* ---------------- 分类 ---------------- */
  router.get('/categories', (req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM entries e WHERE e.category_id = c.id) AS count
           FROM categories c
          ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    res.json({ items: rows.map(serializeCategory) });
  });

  router.post('/categories', requireAuth, (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'bad_request', message: '分类名称不能为空' });
    try {
      const max = db.prepare(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM categories`).get().m;
      const info = db
        .prepare(`INSERT INTO categories (name, sort_order) VALUES (?, ?)`)
        .run(name, max + 1);
      res.status(201).json({ item: { id: info.lastInsertRowid, name, sortOrder: max + 1, count: 0 } });
    } catch (err) {
      res.status(409).json({ error: 'conflict', message: '分类名称已存在' });
    }
  });

  router.patch('/categories/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'bad_request', message: '分类名称不能为空' });
    const exists = db.prepare(`SELECT id FROM categories WHERE id = ?`).get(id);
    if (!exists) return res.status(404).json({ error: 'not_found', message: '分类不存在' });
    try {
      db.prepare(`UPDATE categories SET name = ? WHERE id = ?`).run(name, id);
      res.json({ item: { id, name } });
    } catch {
      res.status(409).json({ error: 'conflict', message: '分类名称已存在' });
    }
  });

  router.delete('/categories/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM categories WHERE id = ?`).run(id);
    res.json({ ok: true });
  });

  router.post('/categories/reorder', requireAuth, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
    const stmt = db.prepare(`UPDATE categories SET sort_order = ? WHERE id = ?`);
    db.transaction(() => ids.forEach((id, index) => stmt.run(index, id)))();
    res.json({ ok: true });
  });

  /* ---------------- 条目 ---------------- */
  router.get('/entries', (req, res) => {
    const rows = db.prepare(`${ENTRY_SELECT} ORDER BY e.sort_order ASC, e.id ASC`).all();
    const items = rows.map((row) => serializeEntry(row, Boolean(req.user)));
    res.json({ items });
  });

  router.get('/entries/:id', (req, res) => {
    const row = db.prepare(`${ENTRY_SELECT} WHERE e.id = ?`).get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'not_found', message: '条目不存在' });
    res.json({ item: serializeEntry(row, Boolean(req.user)) });
  });

  router.post('/entries', requireAuth, (req, res) => {
    const title = String(req.body?.title || '').trim();
    const url = normalizeUrl(req.body?.url);
    if (!title) return res.status(400).json({ error: 'bad_request', message: '标题不能为空' });
    if (!url) return res.status(400).json({ error: 'bad_request', message: '地址不能为空' });

    let categoryId = req.body?.categoryId ? Number(req.body.categoryId) : null;
    if (categoryId && !db.prepare(`SELECT id FROM categories WHERE id = ?`).get(categoryId)) {
      categoryId = null;
    }

    const max = db.prepare(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM entries`).get().m;
    const secret = parseSecret(req.body?.account, req.body?.password);
    const info = db
      .prepare(
        `INSERT INTO entries (category_id, title, url, secret, description, icon, tags, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        categoryId,
        title,
        url,
        secret,
        String(req.body?.description || '').trim(),
        String(req.body?.icon || '').trim(),
        normalizeTags(req.body?.tags),
        max + 1
      );

    const row = db.prepare(`${ENTRY_SELECT} WHERE e.id = ?`).get(info.lastInsertRowid);
    res.status(201).json({ item: serializeEntry(row, true) });
  });

  router.patch('/entries/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const current = db.prepare(`SELECT * FROM entries WHERE id = ?`).get(id);
    if (!current) return res.status(404).json({ error: 'not_found', message: '条目不存在' });

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : current.title;
    const url = req.body?.url !== undefined ? normalizeUrl(req.body.url) : current.url;
    if (!title) return res.status(400).json({ error: 'bad_request', message: '标题不能为空' });
    if (!url) return res.status(400).json({ error: 'bad_request', message: '地址不能为空' });

    let categoryId = current.category_id;
    if (req.body?.categoryId !== undefined) {
      categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      if (categoryId && !db.prepare(`SELECT id FROM categories WHERE id = ?`).get(categoryId)) {
        categoryId = null;
      }
    }

    let secret = current.secret;
    if (req.body?.account !== undefined || req.body?.password !== undefined) {
      let prev = {};
      if (secret) {
        try {
          prev = decryptJson(config.masterKey, secret) || {};
        } catch (err) {
          console.error('[home-nav] 旧凭据解密失败（主密钥可能已更换）:', err.message);
          prev = {};
        }
      }
      secret = parseSecret(
        req.body?.account !== undefined ? req.body.account : prev.account,
        req.body?.password !== undefined ? req.body.password : prev.password
      );
    }

    db.prepare(
      `UPDATE entries
          SET category_id = ?, title = ?, url = ?, secret = ?, description = ?, icon = ?, tags = ?,
              updated_at = datetime('now')
        WHERE id = ?`
    ).run(
      categoryId,
      title,
      url,
      secret,
      req.body?.description !== undefined ? String(req.body.description).trim() : current.description,
      req.body?.icon !== undefined ? String(req.body.icon).trim() : current.icon,
      req.body?.tags !== undefined ? normalizeTags(req.body.tags) : current.tags,
      id
    );

    const row = db.prepare(`${ENTRY_SELECT} WHERE e.id = ?`).get(id);
    res.json({ item: serializeEntry(row, true) });
  });

  router.delete('/entries/:id', requireAuth, (req, res) => {
    db.prepare(`DELETE FROM entries WHERE id = ?`).run(Number(req.params.id));
    res.json({ ok: true });
  });

  router.post('/entries/reorder', requireAuth, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
    const stmt = db.prepare(`UPDATE entries SET sort_order = ? WHERE id = ?`);
    db.transaction(() => ids.forEach((id, index) => stmt.run(index, id)))();
    res.json({ ok: true });
  });

  /* ---------------- 图标 ---------------- */

  // 读取图标文件：公开（访客也要看卡片）
  router.get('/icons/:name', (req, res) => {
    const file = resolveIconFile(req.params.name);
    if (!file) return res.status(404).json({ error: 'not_found', message: '图标不存在' });
    res.setHeader('Content-Type', mimeOfFile(file));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // 图标可能被浏览器直接打开，锁死脚本能力
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(file);
  });

  // 上传本地图片：前端用 base64 传，省掉 multipart 依赖
  router.post('/icons/upload', requireAuth, (req, res) => {
    let data = String(req.body?.data || '');
    const inline = /^data:([^;]+);base64,([\s\S]*)$/.exec(data);
    if (inline) data = inline[2];
    if (!data) return res.status(400).json({ error: 'bad_request', message: '没有收到图片数据' });

    let buffer;
    try {
      buffer = Buffer.from(data, 'base64');
    } catch {
      return res.status(400).json({ error: 'bad_request', message: '图片数据格式不正确' });
    }
    if (!buffer.length) return res.status(400).json({ error: 'bad_request', message: '图片为空' });
    if (buffer.length > MAX_ICON_BYTES) {
      return res.status(413).json({ error: 'too_large', message: '图片不能超过 512KB' });
    }

    const mime = sniffMime(buffer);
    if (!mime) {
      return res.status(400).json({
        error: 'bad_request',
        message: '只支持 PNG / JPG / GIF / WEBP / ICO / SVG 图片',
      });
    }
    try {
      const name = saveIcon(buffer, mime);
      res.status(201).json({ icon: `api/icons/${name}` });
    } catch (err) {
      res.status(400).json({ error: 'bad_request', message: err.message });
    }
  });

  // 从站点自动抓 favicon
  router.post('/icons/fetch', requireAuth, async (req, res) => {
    const url = normalizeUrl(req.body?.url);
    if (!url) return res.status(400).json({ error: 'bad_request', message: '请先填写访问地址' });
    try {
      const { buffer, mime, source } = await fetchFavicon(url);
      const name = saveIcon(buffer, mime);
      res.json({ icon: `api/icons/${name}`, source });
    } catch (err) {
      res.status(502).json({ error: 'fetch_failed', message: err.message || '获取图标失败' });
    }
  });

  /* ---------------- 外观设置 ---------------- */

  const DEFAULT_SETTINGS = {
    background: 'preset:nebula',
    backgroundDim: 55,
    backgroundBlur: 0,
  };

  function readSettings() {
    const rows = db.prepare(`SELECT key, value FROM settings`).all();
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const num = (key, fallback) => {
      const value = Number(map[key]);
      return Number.isFinite(value) ? value : fallback;
    };
    return {
      background: map.background ?? DEFAULT_SETTINGS.background,
      backgroundDim: clamp(num('backgroundDim', DEFAULT_SETTINGS.backgroundDim), 0, 95),
      backgroundBlur: clamp(num('backgroundBlur', DEFAULT_SETTINGS.backgroundBlur), 0, 30),
    };
  }

  // 公开：访客也要用同一套背景
  router.get('/settings', (req, res) => {
    res.json({ settings: readSettings() });
  });

  router.put('/settings', requireAuth, (req, res) => {
    const body = req.body || {};
    const upsert = db.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
    db.transaction(() => {
      if (body.background !== undefined) {
        upsert.run('background', String(body.background).trim().slice(0, 500));
      }
      if (body.backgroundDim !== undefined) {
        upsert.run('backgroundDim', String(clamp(Number(body.backgroundDim), 0, 95)));
      }
      if (body.backgroundBlur !== undefined) {
        upsert.run('backgroundBlur', String(clamp(Number(body.backgroundBlur), 0, 30)));
      }
    })();
    res.json({ settings: readSettings() });
  });

  /* ---------------- 背景图 ---------------- */

  router.get('/background/:name', (req, res) => {
    const file = resolveBackgroundFile(req.params.name);
    if (!file) return res.status(404).json({ error: 'not_found', message: '背景图不存在' });
    res.setHeader('Content-Type', mimeOfFile(file));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(file);
  });

  router.post('/background/upload', requireAuth, (req, res) => {
    let data = String(req.body?.data || '');
    const inline = /^data:([^;]+);base64,([\s\S]*)$/.exec(data);
    if (inline) data = inline[2];
    if (!data) return res.status(400).json({ error: 'bad_request', message: '没有收到图片数据' });

    let buffer;
    try {
      buffer = Buffer.from(data, 'base64');
    } catch {
      return res.status(400).json({ error: 'bad_request', message: '图片数据格式不正确' });
    }
    if (!buffer.length) return res.status(400).json({ error: 'bad_request', message: '图片为空' });
    if (buffer.length > MAX_BACKGROUND_BYTES) {
      return res.status(413).json({ error: 'too_large', message: '背景图不能超过 8MB' });
    }

    const mime = sniffMime(buffer);
    if (!mime) {
      return res.status(400).json({
        error: 'bad_request',
        message: '只支持 PNG / JPG / GIF / WEBP / ICO / SVG 图片',
      });
    }
    try {
      const name = saveBackground(buffer, mime);
      res.status(201).json({ background: `api/background/${name}` });
    } catch (err) {
      res.status(400).json({ error: 'bad_request', message: err.message });
    }
  });

  /* ---------------- 导出 ---------------- */
  router.get('/export', requireAuth, (req, res) => {
    const rows = db.prepare(`${ENTRY_SELECT} ORDER BY e.sort_order ASC, e.id ASC`).all();
    const categories = db
      .prepare(`SELECT * FROM categories ORDER BY sort_order ASC, id ASC`)
      .all();
    res.json({
      exportedAt: new Date().toISOString(),
      categories: categories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sort_order })),
      entries: rows.map((row) => serializeEntry(row, true)),
    });
  });

  return router;
}
