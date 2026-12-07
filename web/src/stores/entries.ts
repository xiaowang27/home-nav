import { defineStore } from 'pinia';
import { api } from '../api/client';
import type { Category, Entry, EntryPayload } from '../types';

export const useEntriesStore = defineStore('entries', {
  state: () => ({
    entries: [] as Entry[],
    categories: [] as Category[],
    loading: false,
    loaded: false,
  }),
  getters: {
    byCategory(state): Array<{ id: number | null; name: string; items: Entry[] }> {
      const groups: Array<{ id: number | null; name: string; items: Entry[] }> = [];
      for (const cat of state.categories) {
        groups.push({
          id: cat.id,
          name: cat.name,
          items: state.entries.filter((e) => e.categoryId === cat.id),
        });
      }
      const loose = state.entries.filter((e) => !e.categoryId || !state.categories.some((c) => c.id === e.categoryId));
      if (loose.length) groups.push({ id: null, name: '未分类', items: loose });
      return groups;
    },
  },
  actions: {
    async fetchAll(force = false) {
      if (this.loaded && !force) return;
      this.loading = true;
      try {
        const [entriesRes, catsRes] = await Promise.all([
          api.get<{ items: Entry[] }>('/entries'),
          api.get<{ items: Category[] }>('/categories'),
        ]);
        this.entries = entriesRes.items;
        this.categories = catsRes.items;
        this.loaded = true;
      } finally {
        this.loading = false;
      }
    },
    async create(payload: EntryPayload) {
      const res = await api.post<{ item: Entry }>('/entries', payload);
      this.entries.push(res.item);
      await this.refreshCategoryCounts();
      return res.item;
    },
    async update(id: number, payload: Partial<EntryPayload>) {
      const res = await api.patch<{ item: Entry }>(`/entries/${id}`, payload);
      const idx = this.entries.findIndex((e) => e.id === id);
      if (idx >= 0) this.entries[idx] = res.item;
      await this.refreshCategoryCounts();
      return res.item;
    },
    async remove(id: number) {
      await api.del(`/entries/${id}`);
      this.entries = this.entries.filter((e) => e.id !== id);
      await this.refreshCategoryCounts();
    },
    /**
     * 上下移动一条目。排序在「同一分类内」进行：
     * 跨分类换位在导航页上看不出效果，还会让分类之间的顺序错乱。
     */
    async move(id: number, direction: -1 | 1) {
      const target = this.entries.find((e) => e.id === id);
      if (!target) return;

      const siblings = this.entries
        .filter((e) => (e.categoryId ?? null) === (target.categoryId ?? null))
        .sort((a, b) => a.sortOrder - b.sortOrder);

      const idx = siblings.findIndex((e) => e.id === id);
      const swapWith = idx + direction;
      if (idx < 0 || swapWith < 0 || swapWith >= siblings.length) return;

      const reordered = [...siblings];
      [reordered[idx], reordered[swapWith]] = [reordered[swapWith], reordered[idx]];
      const ids = reordered.map((e) => e.id);

      await api.post('/entries/reorder', { ids });

      const orderMap = new Map(ids.map((value, index) => [value, index]));
      this.entries = this.entries.map((e) =>
        orderMap.has(e.id) ? { ...e, sortOrder: orderMap.get(e.id) as number } : e
      );
    },
    async createCategory(name: string) {
      const res = await api.post<{ item: Category }>('/categories', { name });
      this.categories.push({ ...res.item, count: 0 });
    },
    async renameCategory(id: number, name: string) {
      await api.patch(`/categories/${id}`, { name });
      const cat = this.categories.find((c) => c.id === id);
      if (cat) cat.name = name;
    },
    async removeCategory(id: number) {
      await api.del(`/categories/${id}`);
      this.categories = this.categories.filter((c) => c.id !== id);
      this.entries = this.entries.map((e) => (e.categoryId === id ? { ...e, categoryId: null } : e));
    },
    async refreshCategoryCounts() {
      const res = await api.get<{ items: Category[] }>('/categories');
      this.categories = res.items;
    },
  },
});
