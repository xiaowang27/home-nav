import { defineStore } from 'pinia';
import { api } from '../api/client';

export interface SiteSettings {
  /** preset:nebula / preset:aurora / preset:grid / preset:void，或图片地址 */
  background: string;
  /** 图片背景的遮罩浓度 0-95 */
  backgroundDim: number;
  /** 图片背景的模糊度 0-30 */
  backgroundBlur: number;
}

const DEFAULTS: SiteSettings = {
  background: 'preset:nebula',
  backgroundDim: 55,
  backgroundBlur: 0,
};

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    settings: { ...DEFAULTS } as SiteSettings,
    loaded: false,
  }),
  actions: {
    async fetchSettings(force = false) {
      if (this.loaded && !force) return;
      try {
        const res = await api.get<{ settings: SiteSettings }>('/settings');
        this.settings = { ...DEFAULTS, ...res.settings };
      } catch {
        /* 读不到就用默认预设 */
      } finally {
        this.loaded = true;
      }
    },
    async update(patch: Partial<SiteSettings>) {
      const res = await api.put<{ settings: SiteSettings }>('/settings', patch);
      this.settings = { ...DEFAULTS, ...res.settings };
      return this.settings;
    },
  },
});
