/**
 * 图标色调分析与底色决策
 *
 * 背景：图标块（.appicon）原本用「标题哈希」派生一个强调色做渐变底，
 * 但很多站点的 favicon 自带透明区域（比如哔哩哔哩的蓝色电视图标，
 * 屏幕内部就是镂空的），底色会从这些透明像素里透出来，
 * 于是出现「蓝色图标 + 黄色底」这种割裂感（GitHub 的猫同理）。
 *
 * 这里在浏览器里把图标画到 canvas 上取真实像素，按 WCAG 相对亮度算出
 * 它与卡片底色的对比度，再决定图标块怎么显示：
 *   - 对比度够（彩色图标如哔哩哔哩蓝电视）：完全透明，站点自己的颜色原样呈现
 *   - 对比度不足但图标接近纯黑/纯白：反相一次（黑猫变白猫），底色仍透明
 *   - 对比度不足且图标有颜色：垫一层与卡片相反的底色，保证轮廓清晰
 *   - 读不到像素（跨域图片污染画布）：保持改动前的观感，绝不瞎猜
 */

/** 卡片底色的 WCAG 相对亮度（由 base.css 的 --surface 叠加 --paper 得出） */
const DARK_CARD_LUM = 0.007;
const LIGHT_CARD_LUM = 0.96;

/** 低于这个对比度就认为图标会看不清，需要反相或垫底 */
const MIN_CONTRAST = 2.2;

/** 单个像素的最大最小通道差小于这个值就算灰度（out of 255） */
const GRAY_SPREAD = 16;

/** 灰度像素占比达到这个比例，才允许整体反相（避免破坏品牌色） */
const MONO_RATIO = 0.97;

/** 少于这么多个不透明像素，像素分析不可信 */
const MIN_OPAQUE = 8;

export interface IconTone {
  /** measured=分析成功；unknown=读不到像素；empty=图标本身是空的 */
  kind: 'measured' | 'unknown' | 'empty';
  /** 不透明像素的平均 WCAG 相对亮度 0~1 */
  luminance: number;
  /** 灰度像素占比 0~1 */
  grayRatio: number;
  /** 是否可以安全反相：几乎整张图都是灰度 */
  mono: boolean;
}

/** 同一个图标会出现在卡片、弹窗、后台列表里，按图片地址缓存避免重复分析 */
const cache = new Map<string, IconTone>();

const UNKNOWN_TONE: IconTone = {
  kind: 'unknown',
  luminance: 0.5,
  grayRatio: 0,
  mono: false,
};

/** sRGB 单通道线性化（WCAG 2.1 定义） */
function linearize(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** 两个相对亮度之间的对比度 */
export function contrastRatio(l1: number, l2: number): number {
  const a = Math.max(l1, l2);
  const b = Math.min(l1, l2);
  return (a + 0.05) / (b + 0.05);
}

function measure(img: HTMLImageElement): IconTone {
  // 统一缩到 32px 以内取样，够用且省开销
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return UNKNOWN_TONE;

  let data: Uint8ClampedArray;
  try {
    ctx.drawImage(img, 0, 0, size, size);
    data = ctx.getImageData(0, 0, size, size).data;
  } catch {
    // 跨域图片污染了画布，读不到像素
    return UNKNOWN_TONE;
  }

  let lumSum = 0;
  let gray = 0;
  let opaque = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue; // 半透明边缘不算，聚焦图标主体
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    opaque += 1;
    lumSum += 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min <= GRAY_SPREAD) gray += 1;
  }
  // 一个不透明像素都没有：图标本身是空的，等同于没有图标
  if (!opaque) return { ...UNKNOWN_TONE, kind: 'empty' };
  // 有像素但太少：亮度由一两个像素决定，分类会乱跳，不可信
  if (opaque < MIN_OPAQUE) return UNKNOWN_TONE;

  const grayRatio = gray / opaque;
  return {
    kind: 'measured',
    luminance: lumSum / opaque,
    grayRatio,
    mono: grayRatio >= MONO_RATIO,
  };
}

/**
 * 分析一个已经加载完成的图标元素。
 * @param key 缓存键，用图片自身的地址（img.currentSrc），避免切换图标时串键
 * @param img 已经 load 完成的 <img> 元素
 */
export function analyzeIconTone(key: string, img: HTMLImageElement): IconTone {
  const cached = cache.get(key);
  if (cached) return cached;

  const tone = measure(img);
  cache.set(key, tone);
  return tone;
}

/** 图标块底色方案 */
export interface IconChrome {
  /**
   * clear=完全透明；light=浅色底；dark=深色底；
   * accent=保留原来的强调色渐变底（读不到像素时的安全兜底）
   */
  plate: 'clear' | 'light' | 'dark' | 'accent';
  /** 是否把图标反相（纯黑/纯白图标反相后对比度最高） */
  invert: boolean;
}

/**
 * 根据图标色调和当前主题，决定图标块的底色。
 *
 * 原则：图标自己能站得住就完全透明（用户诉求）；
 * 只有图标会隐身时才垫一层对比色。
 */
export function decideIconChrome(tone: IconTone, darkTheme: boolean): IconChrome {
  // 读不到像素 -> 不确定 -> 保持改动前的观感，避免远程图标直接隐身
  if (tone.kind !== 'measured') return { plate: 'accent', invert: false };

  const cardLum = darkTheme ? DARK_CARD_LUM : LIGHT_CARD_LUM;
  const contrast = contrastRatio(tone.luminance, cardLum);
  if (contrast >= MIN_CONTRAST) return { plate: 'clear', invert: false };

  // 会隐身：纯黑或纯白的图标反相最干净（底色依然透明）
  if (tone.mono && (tone.luminance < 0.2 || tone.luminance > 0.8)) {
    return { plate: 'clear', invert: true };
  }
  // 有颜色的暗/亮图标：反相会改品牌色，改为垫一层对比底
  return { plate: darkTheme ? 'light' : 'dark', invert: false };
}
