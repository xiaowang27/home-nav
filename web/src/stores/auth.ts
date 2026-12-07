import { defineStore } from 'pinia';
import { api, ApiError } from '../api/client';
import type { User } from '../types';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as User | null,
    status: 'unknown' as 'unknown' | 'ready',
  }),
  getters: {
    isLoggedIn: (state) => Boolean(state.user),
  },
  actions: {
    async fetchMe() {
      try {
        const res = await api.get<{ user: User }>('/auth/me');
        this.user = res.user;
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 401) {
          // 网络异常时也按未登录处理，但保留 status 便于提示
          this.user = null;
        }
        this.user = null;
      } finally {
        this.status = 'ready';
      }
    },
    async login(username: string, password: string) {
      const res = await api.post<{ user: User }>('/auth/login', { username, password });
      this.user = res.user;
      this.status = 'ready';
      return res.user;
    },
    async logout() {
      try {
        await api.post('/auth/logout');
      } finally {
        this.user = null;
        this.status = 'ready';
      }
    },
    async changePassword(currentPassword: string, newPassword: string) {
      await api.patch('/auth/password', { currentPassword, newPassword });
    },
  },
});
