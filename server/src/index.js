import crypto from 'node:crypto';
import { assertConfig, config } from './config.js';
import { getDb } from './db.js';
import { createApp } from './app.js';
import { hashPassword } from './crypto.js';
import { purgeExpiredSessions } from './auth.js';

assertConfig();

const db = getDb();

/** 首次启动时用环境变量里的账号密码创建管理员；已有用户时不再覆盖 */
function bootstrapAdmin() {
  const count = db.prepare(`SELECT COUNT(*) AS c FROM users`).get().c;
  if (count > 0) {
    if (config.adminPassword) {
      console.log('[home-nav] 已存在管理员账号，忽略 ADMIN_PASSWORD（如需改密码请在管理页修改）');
    }
    return;
  }
  const password = config.adminPassword || crypto.randomBytes(9).toString('base64url');
  db.prepare(
    `INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')`
  ).run(config.adminUsername, hashPassword(password));
  if (!config.adminPassword) {
    console.log(`\n[home-nav] 已创建管理员账号：${config.adminUsername}`);
    console.log(`[home-nav] 初始密码（请立即保存，之后可用管理页修改）：${password}\n`);
  } else {
    console.log(`[home-nav] 已创建管理员账号：${config.adminUsername}`);
  }
}

bootstrapAdmin();
purgeExpiredSessions(db);
const timer = setInterval(() => purgeExpiredSessions(db), 60 * 60 * 1000);
if (typeof timer.unref === 'function') timer.unref();

const app = createApp(db);

app.listen(config.port, '0.0.0.0', () => {
  const base = config.basePath || '';
  console.log(`[home-nav] 服务已启动: http://0.0.0.0:${config.port}${base}/`);
  console.log(`[home-nav] 数据文件: ${config.dbFile}`);
});
