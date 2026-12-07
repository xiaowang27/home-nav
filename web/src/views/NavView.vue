<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import SideRail from '../components/SideRail.vue';
import EntryCard from '../components/EntryCard.vue';
import { useEntriesStore } from '../stores/entries';
import { useAuthStore } from '../stores/auth';
import { useTheme } from '../composables/useTheme';

const store = useEntriesStore();
const auth = useAuthStore();
const { mode, toggle, resolvedTheme } = useTheme();

const keyword = ref('');
const activeKey = ref('all');
const searchInput = ref<HTMLInputElement | null>(null);

onMounted(() => {
  store.fetchAll();
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});

/** ⌘K / Ctrl+K 或直接按 / 聚焦搜索框 */
function onKeydown(event: KeyboardEvent) {
  const tag = (event.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const isK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
  if (!isK && event.key !== '/') return;
  event.preventDefault();
  searchInput.value?.focus();
  searchInput.value?.select();
}

const railItems = computed(() => {
  const items = [{ key: 'all', name: '全部', count: store.entries.length }];
  for (const cat of store.categories) {
    items.push({ key: `c${cat.id}`, name: cat.name, count: cat.count });
  }
  const loose = store.entries.filter((e) => !e.categoryId).length;
  if (loose) items.push({ key: 'none', name: '未分类', count: loose });
  return items;
});

const visibleGroups = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  const key = activeKey.value;

  return store.byCategory
    .map((group) => ({
      ...group,
      items: group.items.filter((entry) => {
        if (key === 'none' && entry.categoryId) return false;
        if (key.startsWith('c') && String(entry.categoryId) !== key.slice(1)) return false;
        if (!kw) return true;
        const haystack = [entry.title, entry.url, entry.description, entry.categoryName ?? '', ...entry.tags]
          .join(' ')
          .toLowerCase();
        return haystack.includes(kw);
      }),
    }))
    .filter((group) => group.items.length > 0);
});

const currentTitle = computed(() => {
  if (keyword.value.trim()) return `搜索「${keyword.value.trim()}」`;
  const found = railItems.value.find((i) => i.key === activeKey.value);
  return found ? found.name : '全部';
});

const themeIcon = computed(() => (resolvedTheme() === 'dark' ? '☀' : '☾'));

async function logout() {
  await auth.logout();
  await store.fetchAll(true);
}
</script>

<template>
  <div class="shell">
    <SideRail
      :items="railItems"
      :active-key="activeKey"
      @select="activeKey = $event"
      foot-note="本地部署 · 数据留在 NAS"
    />

    <main class="main">
      <header class="topbar">
        <div class="topbar__heading">
          <span class="topbar__title">{{ currentTitle }}</span>
          <span class="topbar__meta">
            {{ store.entries.length }} 个条目 · {{ store.categories.length }} 个分类
          </span>
        </div>

        <div class="search">
          <span class="search__icon">⌕</span>
          <input
            ref="searchInput"
            v-model="keyword"
            class="search__input"
            type="search"
            placeholder="搜索标题、地址、标签…"
            aria-label="搜索导航条目"
          />
          <button v-if="keyword" class="search__clear" type="button" @click="keyword = ''">✕</button>
          <kbd v-else class="search__kbd">⌘K</kbd>
        </div>

        <span class="topbar__spacer" />

        <button
          class="btn btn--icon"
          type="button"
          :title="mode === 'auto' ? '跟随系统' : '切换深浅色'"
          @click="toggle"
        >
          {{ themeIcon }}
        </button>

        <RouterLink v-if="!auth.isLoggedIn" class="btn btn--primary" to="/login">登录</RouterLink>
        <template v-else>
          <RouterLink class="btn" to="/admin">管理</RouterLink>
          <button class="btn btn--ghost" type="button" @click="logout">退出</button>
        </template>
      </header>

      <template v-if="visibleGroups.length">
        <section v-for="group in visibleGroups" :key="group.name" class="section">
          <div class="section__head">
            <span class="section__title">{{ group.name }}</span>
            <span class="section__count">{{ group.items.length }}</span>
            <span class="section__line" />
          </div>
          <div class="grid">
            <EntryCard
              v-for="entry in group.items"
              :key="entry.id"
              :entry="entry"
              :logged-in="auth.isLoggedIn"
            />
          </div>
        </section>
      </template>

      <div v-else-if="store.loading" class="empty">正在读取导航…</div>

      <div v-else-if="store.entries.length === 0" class="empty">
        <div class="empty__glyph">⌘</div>
        <div class="empty__title">还没有任何导航条目</div>
        <div v-if="auth.isLoggedIn">到「管理」页添加第一个书签或私有服务。</div>
        <div v-else>管理员登录后即可添加。</div>
      </div>

      <div v-else class="empty">
        <div class="empty__glyph">⌕</div>
        <div class="empty__title">没有匹配的结果</div>
        <div>换个关键词，或切换到其它分类。</div>
      </div>
    </main>
  </div>
</template>
