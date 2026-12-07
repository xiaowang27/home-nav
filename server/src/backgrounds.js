import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { ICON_EXT } from './icons.js';

const BG_DIR = path.join(config.dataDir, 'backgrounds');

/** 背景图上限 8MB */
export const MAX_BACKGROUND_BYTES = 8 * 1024 * 1024;

/** 落盘并返回文件名 */
export function saveBackground(buffer, mime) {
  const ext = ICON_EXT[mime];
  if (!ext) throw new Error('不支持的图片格式');
  fs.mkdirSync(BG_DIR, { recursive: true });
  const name = `${crypto.randomBytes(8).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(BG_DIR, name), buffer);
  return name;
}

/** 只允许访问我们自己生成的文件名，防目录穿越 */
export function resolveBackgroundFile(name) {
  if (!/^[a-f0-9]{16}\.(png|jpg|gif|webp|ico|svg)$/.test(String(name))) return null;
  const file = path.join(BG_DIR, String(name));
  return fs.existsSync(file) ? file : null;
}
