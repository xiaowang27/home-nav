import { ref, watchEffect } from 'vue';

export type ThemeMode = 'light' | 'dark' | 'auto';

function readStored(): ThemeMode {
  try {
    const v = localStorage.getItem('hn-theme');
    if (v === 'light' || v === 'dark' || v === 'auto') return v;
  } catch {
    /* ignore */
  }
  // 默认深色：整体视觉是深空 HUD 风格
  return 'dark';
}

const mode = ref<ThemeMode>(readStored());

function prefersDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolvedTheme(): 'light' | 'dark' {
  if (mode.value === 'auto') return prefersDark() ? 'dark' : 'light';
  return mode.value;
}

function apply() {
  document.documentElement.setAttribute('data-theme', resolvedTheme());
}

watchEffect(apply);

if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (mode.value === 'auto') apply();
  };
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
  else if (typeof mq.addListener === 'function') mq.addListener(onChange);
}

export function useTheme() {
  function set(next: ThemeMode) {
    mode.value = next;
    try {
      localStorage.setItem('hn-theme', next);
    } catch {
      /* ignore */
    }
    apply();
  }
  function toggle() {
    set(resolvedTheme() === 'dark' ? 'light' : 'dark');
  }
  return { mode, set, toggle, resolvedTheme };
}
