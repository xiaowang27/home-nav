import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { attachUser } from './auth.js';
import { createApiRouter } from './routes.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', true);
  app.use(express.json({ limit: '12mb' }));

  /**
   * 兼容两种反代方式：
   * 1) nginx 用 `proxy_pass http://app:8787/;`（带尾斜杠）把 /nav/ 前缀剥掉 —— 此时请求是 /api/xxx，直接放行；
   * 2) nginx 不剥前缀 —— 此时请求是 /nav/api/xxx，这里手动剥掉。
   */
  app.use((req, res, next) => {
    const bp = config.basePath;
    if (bp && (req.url === bp || req.url.startsWith(`${bp}/`))) {
      req.url = req.url.slice(bp.length) || '/';
      if (!req.url.startsWith('/')) req.url = `/${req.url}`;
    }
    next();
  });

  app.use(attachUser(db));

  /**
   * 接口请求日志：排查「登录后又提示需要登录」这类问题时，
   * 一眼就能看出请求打到哪个路径、返回什么状态、请求里带没带会话。
   * 只记录是否存在会话，不记录 Cookie 内容。
   */
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    const started = Date.now();
    res.on('finish', () => {
      const sess = req.user ? req.user.username : '-';
      const hasCookie = /hn_session=/.test(String(req.headers.cookie || ''));
      console.log(
        `[home-nav] ${res.statusCode} ${req.method} ${req.originalUrl} ${Date.now() - started}ms sess=${sess} cookie=${hasCookie ? 'y' : 'n'}`
      );
    });
    next();
  });

  app.use('/api', createApiRouter(db));

  const indexFile = path.join(config.staticDir, 'index.html');
  const hasStatic = fs.existsSync(config.staticDir);

  if (hasStatic) {
    app.use(
      express.static(config.staticDir, {
        index: 'index.html',
        maxAge: '7d',
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      })
    );
  }

  // SPA 前端路由回退（/login、/admin 等）
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();
    if (!hasStatic || !fs.existsSync(indexFile)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not_found', message: '接口不存在' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const type = err?.type;
    const status = type === 'entity.parse.failed' ? 400 : type === 'entity.too.large' ? 413 : 500;
    if (status === 500) console.error('[home-nav] 未捕获错误:', err);
    const code = status === 400 ? 'bad_request' : status === 413 ? 'too_large' : 'server_error';
    const message = status === 413 ? '请求体过大（图标上限 512KB，背景图上限 8MB）' : err.message;
    res.status(status).json({ error: code, message });
  });

  return app;
}
