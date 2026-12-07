import { API_BASE } from '../api/client';

const PALETTE = [
  '#0f6e68',
  '#a4532a',
  '#3b5bdb',
  '#7a3f8f',
  '#4a7c2f',
  '#3d5a80',
  '#8a5a2b',
  '#a03340',
  '#0b6a7a',
  '#5a5f9e',
];

/** 根据标题派生一个稳定的强调色 */
export function accentOf(seed: string): string {
  let hash = 0;
  const s = String(seed || '');
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) % 100000;
  }
  return PALETTE[hash % PALETTE.length];
}

/** 取主机名（去掉协议），导航卡片上显示得更干净 */
export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname && u.pathname !== '/' ? u.pathname : '';
    return `${u.host}${path}`;
  } catch {
    return String(url || '');
  }
}

/** 取首字/首字符作为卡片图标 */
export function glyphOf(title: string): string {
  const t = String(title || '').trim();
  if (!t) return '·';
  return t.slice(0, 1).toUpperCase();
}

/**
 * 图标值是不是图片：
 * - http(s) 链接（联网图标）
 * - data:（前端预览用）
 * - api/icons/xxx（上传或自动抓取后存到本地的）
 * - / 开头的站内绝对路径
 */
export function isImageIcon(icon?: string | null): boolean {
  const v = String(icon || '').trim();
  if (!v) return false;
  return /^(https?:\/\/|data:image\/|api\/icons\/|\/)/i.test(v);
}

/** 把图标值解析成可以直接给 <img src> 用的地址 */
export function resolveIconUrl(icon: string): string {
  const v = String(icon || '').trim();
  if (/^(https?:\/\/|data:)/i.test(v)) return v;
  if (v.startsWith('/')) return v;
  return `${API_BASE}/${v}`;
}

/** 图标值是文字（emoji / 短字符）时显示什么；没有图标就退回标题首字 */
export function iconText(icon?: string | null, title?: string): string {
  const v = String(icon || '').trim();
  if (v && !isImageIcon(v)) return v.slice(0, 4);
  return glyphOf(title || '');
}
