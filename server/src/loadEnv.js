import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 解析一行 KEY=VALUE，支持 # 注释、单/双引号 */
function parseLine(raw) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return null;

  const eq = line.indexOf('=');
  if (eq <= 0) return null;

  const key = line.slice(0, eq).trim();
  if (!key) return null;

  let value = line.slice(eq + 1).trim();

  // 引号内的 # 不是注释
  const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
  if (quoted) return [key, quoted[2]];

  // 未加引号时，行尾 " # 之后" 视为注释
  value = value.replace(/\s+#.*$/, '').trim();
  return [key, value];
}

/**
 * 加载 .env 到 process.env。
 * 已经存在的真实环境变量优先，不会被文件覆盖。
 * 查找顺序：指定路径 → 当前工作目录/.env → server/.env
 */
export function loadEnvFile(explicitPath) {
  const candidates = [
    explicitPath,
    path.join(process.cwd(), '.env'),
    path.join(here, '..', '.env'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    let text;
    try {
      if (!fs.existsSync(candidate)) continue;
      text = fs.readFileSync(candidate, 'utf8');
    } catch {
      continue;
    }

    let loaded = 0;
    for (const raw of text.split(/\r?\n/)) {
      const pair = parseLine(raw);
      if (!pair) continue;
      const [key, value] = pair;
      if (process.env[key] === undefined) {
        process.env[key] = value;
        loaded += 1;
      }
    }
    if (loaded) {
      console.log(`[home-nav] 已加载环境变量: ${candidate}（${loaded} 项）`);
    }
    return path.resolve(candidate);
  }
  return null;
}
