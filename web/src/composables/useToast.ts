import { reactive } from 'vue';

export interface ToastItem {
  id: number;
  text: string;
  kind: 'ok' | 'error' | 'info';
}

const items = reactive<ToastItem[]>([]);
let seq = 0;

function push(text: string, kind: ToastItem['kind']) {
  const id = ++seq;
  items.push({ id, text, kind });
  window.setTimeout(() => {
    const idx = items.findIndex((t) => t.id === id);
    if (idx >= 0) items.splice(idx, 1);
  }, 3200);
}

export function useToast() {
  return {
    items,
    ok: (text: string) => push(text, 'ok'),
    error: (text: string) => push(text, 'error'),
    info: (text: string) => push(text, 'info'),
  };
}

/**
 * 复制到剪贴板。
 * 注意：http 下的局域网访问不是安全上下文，navigator.clipboard 不可用，
 * 所以必须保留 execCommand 的兜底实现。
 */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 落到兜底 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
