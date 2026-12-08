import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const ICON_DIR = path.join(config.dataDir, 'icons');

/** 单个图标上限 512KB */
export const MAX_ICON_BYTES = 512 * 1024;

export const ICON_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/svg+xml': '.svg',
};

const EXT_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

export function ensureIconDir() {
  fs.mkdirSync(ICON_DIR, { recursive: true });
  return ICON_DIR;
}

/** 用文件头判断真实类型，不信任请求里的 Content-Type */
export function sniffMime(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const ascii6 = buf.subarray(0, 6).toString('latin1');
  if (ascii6 === 'GIF89a' || ascii6 === 'GIF87a') return 'image/gif';
  if (buf.length >= 12) {
    const riff = buf.subarray(0, 4).toString('latin1');
    const webp = buf.subarray(8, 12).toString('latin1');
    if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  }
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return 'image/x-icon';
  const head = buf.subarray(0, 1024).toString('utf8').trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

/** 落盘并返回文件名 */
export function saveIcon(buffer, mime) {
  const ext = ICON_EXT[mime];
  if (!ext) throw new Error('不支持的图片格式');
  ensureIconDir();
  const name = `${crypto.randomBytes(8).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(ICON_DIR, name), buffer);
  return name;
}

/** 只允许访问我们自己生成的文件名，防目录穿越 */
export function resolveIconFile(name) {
  if (!/^[a-f0-9]{16}\.(png|jpg|gif|webp|ico|svg)$/.test(String(name))) return null;
  const file = path.join(ensureIconDir(), String(name));
  return fs.existsSync(file) ? file : null;
}

export function mimeOfFile(file) {
  return EXT_MIME[path.extname(file)] || 'application/octet-stream';
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 有些站点会拒绝「不像浏览器」的 UA（Cloudflare 等），直接返回 403。
 * 所以带上常见浏览器特征，同时在末尾标明自己的身份。
 */
const FETCH_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/126.0.0.0 Safari/537.36 home-nav-icon-fetcher/1.0';

/** 属性值可能带双引号、单引号，或者完全不加引号 */
function attrRe(name) {
  return new RegExp(`(?<![-\\w])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
}
const REL_RE = attrRe('rel');
const HREF_RE = attrRe('href');

function pickAttr(match) {
  if (!match) return '';
  return match[1] ?? match[2] ?? match[3] ?? '';
}

/** href 里常见 &amp; 这类实体，直接 new URL 会把它当成字面量 */
function decodeEntities(text) {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

/**
 * 从目标站点抓一个图标：
 * 1) 先试 /favicon.ico
 * 2) 再读首页 HTML 里的 <link rel="...icon...">
 * 命中第一个可用的图片就返回。
 */
export async function fetchFavicon(target) {
  let pageUrl;
  try {
    pageUrl = new URL(target);
  } catch {
    throw new Error('地址格式不正确');
  }
  if (!/^https?:$/.test(pageUrl.protocol)) throw new Error('只支持 http / https 地址');

  const candidates = [new URL('/favicon.ico', pageUrl.origin).href];

  try {
    const res = await fetchWithTimeout(
      pageUrl.href,
      {
        headers: {
          'User-Agent': FETCH_UA,
          Accept: 'text/html,application/xhtml+xml,*/*',
        },
      },
      8000
    );
    const type = String(res.headers.get('content-type') || '');
    if (res.ok && /html/i.test(type)) {
      const html = (await res.text()).slice(0, 200000);
      for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
        const rel = pickAttr(REL_RE.exec(tag));
        if (!/icon/i.test(rel)) continue;
        const href = decodeEntities(pickAttr(HREF_RE.exec(tag)).trim());
        if (!href) continue;
        // `<link rel="icon" href="data:,">` 之类只是占位，不是真图标
        if (/^data:/i.test(href) && !/^data:image\//i.test(href)) continue;
        try {
          candidates.push(new URL(href, res.url || pageUrl.href).href);
        } catch {
          /* 忽略无法解析的 href */
        }
      }
    }
  } catch {
    /* 首页抓不到就直接靠 /favicon.ico */
  }

  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      const res = await fetchWithTimeout(candidate, {
        headers: { 'User-Agent': FETCH_UA, Accept: 'image/*,*/*' },
      });
      if (!res.ok) continue;
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length < 16 || buffer.length > MAX_ICON_BYTES) continue;
      const mime = sniffMime(buffer);
      if (!mime || !ICON_EXT[mime]) continue;
      // 内联图标可能是很长的 data URI，不适合原样回给前端
      const source = /^data:/i.test(candidate) ? '内联图标（data URI）' : candidate;
      return { buffer, mime, source };
    } catch {
      /* 试下一个候选 */
    }
  }

  throw new Error('没有找到可用的站点图标');
}
