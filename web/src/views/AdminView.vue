<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import SideRail from '../components/SideRail.vue';
import EntryDialog from '../components/EntryDialog.vue';
import AppIcon from '../components/AppIcon.vue';
import { useEntriesStore } from '../stores/entries';
import { useAuthStore } from '../stores/auth';
import { useSettingsStore } from '../stores/settings';
import { useToast } from '../composables/useToast';
import { api } from '../api/client';
import type { Entry } from '../types';

const store = useEntriesStore();
const auth = useAuthStore();
const settingsStore = useSettingsStore();
const router = useRouter();
const toast = useToast();

const tab = ref<'entries' | 'categories' | 'appearance' | 'account'>('entries');

const railItems = computed(() => [
  { key: 'nav', name: '← 返回导航' },
  { key: 'entries', name: '导航条目', count: store.entries.length },
  { key: 'categories', name: '分类', count: store.categories.length },
  { key: 'appearance', name: '外观' },
  { key: 'account', name: '账户' },
]);

const dialogOpen = ref(false);
const editing = ref<Entry | null>(null);
const filter = ref('');
const filling = ref(false);

const newCategory = ref('');
const renaming = ref<{ id: number; name: string } | null>(null);

/** 重命名输入框的双向绑定：renaming 为 null 时也能安全读写 */
const renamingName = computed({
  get: () => renaming.value?.name ?? '',
  set: (value: string) => {
    if (renaming.value) renaming.value.name = value;
  },
});

const currentPassword = ref('');
const nextPassword = ref('');
const confirmPassword = ref('');

/* ---------------- 外观 ---------------- */

const PRESETS = [
  { key: 'preset:nebula', name: '星云' },
  { key: 'preset:aurora', name: '极光' },
  { key: 'preset:grid', name: '网格' },
  { key: 'preset:void', name: '纯色' },
];

const appearance = reactive({ background: 'preset:nebula', backgroundDim: 55, backgroundBlur: 0 });
const bgFileInput = ref<HTMLInputElement | null>(null);
const bgUploading = ref(false);
const savingAppearance = ref(false);

const isPreset = computed(() => appearance.background.startsWith('preset:'));

onMounted(() => {
  store.fetchAll(true);
  settingsStore.fetchSettings().then(() => {
    Object.assign(appearance, settingsStore.settings);
  });
});

function onSelect(key: string) {
  if (key === 'nav') {
    router.push('/');
    return;
  }
  tab.value = key as typeof tab.value;
}

const filteredEntries = computed(() => {
  const kw = filter.value.trim().toLowerCase();
  const list = [...store.entries].sort((a, b) => a.sortOrder - b.sortOrder);
  if (!kw) return list;
  return list.filter((e) =>
    [e.title, e.url, e.categoryName ?? '', ...e.tags].join(' ').toLowerCase().includes(kw)
  );
});

function openCreate() {
  editing.value = null;
  dialogOpen.value = true;
}

function openEdit(entry: Entry) {
  editing.value = entry;
  dialogOpen.value = true;
}

async function save(payload: any) {
  try {
    if (editing.value) {
      await store.update(editing.value.id, payload);
      toast.ok('已保存修改');
    } else {
      await store.create(payload);
      toast.ok('已创建条目');
    }
    dialogOpen.value = false;
  } catch (err: any) {
    toast.error(err?.message || '保存失败');
  }
}

async function remove(entry: Entry) {
  if (!window.confirm(`确定删除「${entry.title}」？该操作不可撤销。`)) return;
  try {
    await store.remove(entry.id);
    toast.ok('已删除');
  } catch (err: any) {
    toast.error(err?.message || '删除失败');
  }
}

async function move(entry: Entry, dir: -1 | 1) {
  try {
    await store.move(entry.id, dir);
  } catch (err: any) {
    toast.error(err?.message || '排序失败');
  }
}

/** 给所有「还没有图标」的条目自动抓一次站点图标 */
async function fillIcons() {
  const targets = store.entries.filter((e) => !e.icon);
  if (!targets.length) {
    toast.info('所有条目都已有图标');
    return;
  }
  filling.value = true;
  let done = 0;
  for (const entry of targets) {
    try {
      const res = await api.post<{ icon: string }>('/icons/fetch', { url: entry.url });
      await store.update(entry.id, { icon: res.icon });
      done += 1;
    } catch {
      /* 抓不到就跳过，保留首字色块 */
    }
  }
  filling.value = false;
  if (done === targets.length) {
    toast.ok(`已为 ${done} 个条目获取图标`);
  } else {
    toast.info(`成功 ${done} 个，${targets.length - done} 个站点没有可用图标`);
  }
}

async function addCategory() {
  const name = newCategory.value.trim();
  if (!name) return;
  try {
    await store.createCategory(name);
    newCategory.value = '';
    toast.ok('已添加分类');
  } catch (err: any) {
    toast.error(err?.message || '添加失败');
  }
}

async function saveRename() {
  if (!renaming.value) return;
  const name = renaming.value.name.trim();
  if (!name) return;
  try {
    await store.renameCategory(renaming.value.id, name);
    renaming.value = null;
    toast.ok('已重命名');
  } catch (err: any) {
    toast.error(err?.message || '重命名失败');
  }
}

async function removeCategory(id: number, name: string) {
  if (!window.confirm(`删除分类「${name}」？分类下的条目会变成未分类，不会被删除。`)) return;
  try {
    await store.removeCategory(id);
    toast.ok('已删除分类');
  } catch (err: any) {
    toast.error(err?.message || '删除失败');
  }
}

async function changePassword() {
  if (nextPassword.value !== confirmPassword.value) {
    toast.error('两次输入的新密码不一致');
    return;
  }
  try {
    await auth.changePassword(currentPassword.value, nextPassword.value);
    currentPassword.value = '';
    nextPassword.value = '';
    confirmPassword.value = '';
    toast.ok('密码已更新');
  } catch (err: any) {
    toast.error(err?.message || '修改失败');
  }
}

/* ---------------- 外观 ---------------- */

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

async function onBackgroundFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    toast.error('背景图不能超过 8MB');
    input.value = '';
    return;
  }
  bgUploading.value = true;
  try {
    const data = await readAsDataURL(file);
    const res = await api.post<{ background: string }>('/background/upload', {
      filename: file.name,
      data,
    });
    appearance.background = res.background;
    toast.ok('背景图已上传，别忘了点保存');
  } catch (err: any) {
    toast.error(err?.message || '上传失败');
  } finally {
    bgUploading.value = false;
    input.value = '';
  }
}

async function saveAppearance() {
  savingAppearance.value = true;
  try {
    await settingsStore.update({
      background: appearance.background,
      backgroundDim: appearance.backgroundDim,
      backgroundBlur: appearance.backgroundBlur,
    });
    toast.ok('外观已保存');
  } catch (err: any) {
    toast.error(err?.message || '保存失败');
  } finally {
    savingAppearance.value = false;
  }
}

async function exportData() {
  try {
    const data = await api.get<any>('/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `home-nav-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.ok('已导出 JSON');
  } catch (err: any) {
    toast.error(err?.message || '导出失败');
  }
}
</script>

<template>
  <div class="shell">
    <SideRail :items="railItems" :active-key="tab" @select="onSelect" foot-note="管理面板" />

    <main class="main">
      <header class="topbar">
        <span class="topbar__title">
          {{
            tab === 'entries'
              ? '导航条目'
              : tab === 'categories'
                ? '分类'
                : tab === 'appearance'
                  ? '外观'
                  : '账户'
          }}
        </span>

        <div v-if="tab === 'entries'" class="search">
          <span class="search__icon">⌕</span>
          <input v-model="filter" class="search__input" type="search" placeholder="搜索条目…" />
        </div>

        <span class="topbar__spacer" />

        <button
          v-if="tab === 'entries'"
          class="btn"
          type="button"
          :disabled="filling"
          title="给还没有图标的条目自动抓取站点图标"
          @click="fillIcons"
        >
          {{ filling ? '获取中…' : '自动补全图标' }}
        </button>
        <button v-if="tab === 'entries'" class="btn btn--primary" type="button" @click="openCreate">
          新建条目
        </button>
      </header>

      <!-- 导航条目 -->
      <template v-if="tab === 'entries'">
        <div v-if="filteredEntries.length" class="rows">
          <div class="row row__head">
            <span></span>
            <span>标题</span>
            <span>地址</span>
            <span>分类</span>
            <span></span>
          </div>
          <div
            v-for="entry in filteredEntries"
            :key="entry.id"
            class="row"
          >
            <AppIcon :icon="entry.icon" :title="entry.title" :size="28" />
            <span class="row__title">{{ entry.title }}</span>
            <span class="row__url">{{ entry.url }}</span>
            <span class="row__cat">{{ entry.categoryName || '未分类' }}</span>
            <span class="row__actions">
              <button class="btn btn--ghost btn--sm" type="button" title="上移" @click="move(entry, -1)">↑</button>
              <button class="btn btn--ghost btn--sm" type="button" title="下移" @click="move(entry, 1)">↓</button>
              <button class="btn btn--sm" type="button" @click="openEdit(entry)">编辑</button>
              <button class="btn btn--danger btn--sm" type="button" @click="remove(entry)">删除</button>
            </span>
          </div>
        </div>

        <div v-else class="empty">
          <div class="empty__title">{{ filter ? '没有匹配的条目' : '还没有导航条目' }}</div>
          <div v-if="!filter">点击右上角「新建条目」添加第一个书签或私有服务。</div>
        </div>
      </template>

      <!-- 分类 -->
      <template v-else-if="tab === 'categories'">
        <div class="stack" style="max-width: 640px">
          <form class="row" style="grid-template-columns: 1fr auto" @submit.prevent="addCategory">
            <input v-model="newCategory" class="input" placeholder="新分类名称，例如：影音、工具、书签" />
            <button class="btn btn--primary" type="submit">添加</button>
          </form>

          <div v-if="store.categories.length" class="rows">
            <div v-for="cat in store.categories" :key="cat.id" class="row" style="grid-template-columns: 1fr 90px auto">
              <span class="row__title">{{ renaming?.id === cat.id ? '' : cat.name }}</span>
              <span class="row__url">{{ cat.count }} 项</span>
              <span class="row__actions">
                <template v-if="renaming?.id === cat.id">
                  <input
                    v-model="renamingName"
                    class="input"
                    style="max-width: 160px"
                    @keyup.enter="saveRename"
                    @keyup.esc="renaming = null"
                  />
                  <button class="btn btn--sm" type="button" @click="saveRename">保存</button>
                  <button class="btn btn--ghost btn--sm" type="button" @click="renaming = null">取消</button>
                </template>
                <template v-else>
                  <button class="btn btn--sm" type="button" @click="renaming = { id: cat.id, name: cat.name }">
                    重命名
                  </button>
                  <button class="btn btn--danger btn--sm" type="button" @click="removeCategory(cat.id, cat.name)">
                    删除
                  </button>
                </template>
              </span>
            </div>
          </div>

          <div v-else class="empty">
            <div class="empty__title">还没有分类</div>
            <div>分类会把导航页拆成几块，比如「常用」「影音」「书签」。</div>
          </div>
        </div>
      </template>

      <!-- 外观 -->
      <template v-else-if="tab === 'appearance'">
        <div class="stack" style="max-width: 640px">
          <div class="rows" style="padding: 18px">
            <div class="stack">
              <div>
                <div class="field__label">背景预设</div>
                <div class="preset-grid">
                  <button
                    v-for="p in PRESETS"
                    :key="p.key"
                    class="preset"
                    type="button"
                    :class="{ 'is-active': appearance.background === p.key }"
                    @click="appearance.background = p.key"
                  >
                    <span class="preset__thumb" :class="`bg--${p.key.slice(7)}`" />
                    <span>{{ p.name }}</span>
                  </button>
                </div>
              </div>

              <div class="field">
                <label class="field__label" for="a-bg">背景图片</label>
                <input
                  id="a-bg"
                  v-model="appearance.background"
                  class="input mono"
                  placeholder="图片链接 https://… ，或点下面的按钮上传"
                />
                <div class="iconpick__buttons">
                  <button class="btn btn--sm" type="button" :disabled="bgUploading" @click="bgFileInput?.click()">
                    {{ bgUploading ? '上传中…' : '上传图片' }}
                  </button>
                  <button
                    v-if="!isPreset"
                    class="btn btn--ghost btn--sm"
                    type="button"
                    @click="appearance.background = 'preset:nebula'"
                  >
                    换回预设
                  </button>
                </div>
                <span class="hint">
                  支持 PNG / JPG / GIF / WEBP，不超过 8MB。图片存在服务器本地，访客也能看到同一张背景。
                </span>
                <input
                  ref="bgFileInput"
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  hidden
                  @change="onBackgroundFile"
                />
              </div>

              <div class="field">
                <label class="field__label" for="a-dim">遮罩浓度 {{ appearance.backgroundDim }}%</label>
                <input
                  id="a-dim"
                  v-model.number="appearance.backgroundDim"
                  class="range"
                  type="range"
                  min="0"
                  max="95"
                  :disabled="isPreset"
                />
              </div>

              <div class="field">
                <label class="field__label" for="a-blur">模糊度 {{ appearance.backgroundBlur }}px</label>
                <input
                  id="a-blur"
                  v-model.number="appearance.backgroundBlur"
                  class="range"
                  type="range"
                  min="0"
                  max="30"
                  :disabled="isPreset"
                />
                <span class="hint">遮罩和模糊只对图片背景生效；预设背景本身就是深色调，不需要。</span>
              </div>

              <button
                class="btn btn--primary btn--auto"
                type="button"
                :disabled="savingAppearance"
                @click="saveAppearance"
              >
                {{ savingAppearance ? '保存中…' : '保存外观' }}
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- 账户 -->
      <template v-else>
        <div class="stack" style="max-width: 520px">
          <div class="rows" style="padding: 18px">
            <div class="stack">
              <div>
                <div class="field__label">当前账号</div>
                <div class="mono" style="margin-top: 4px">{{ auth.user?.username }} · {{ auth.user?.role }}</div>
              </div>
              <div class="field">
                <label class="field__label" for="a-cur">当前密码</label>
                <input id="a-cur" v-model="currentPassword" class="input mono" type="password" autocomplete="current-password" />
              </div>
              <div class="field">
                <label class="field__label" for="a-new">新密码</label>
                <input id="a-new" v-model="nextPassword" class="input mono" type="password" autocomplete="new-password" />
                <span class="hint">至少 6 位</span>
              </div>
              <div class="field">
                <label class="field__label" for="a-cfm">确认新密码</label>
                <input id="a-cfm" v-model="confirmPassword" class="input mono" type="password" autocomplete="new-password" />
              </div>
              <button class="btn btn--primary" type="button" @click="changePassword">更新密码</button>
            </div>
          </div>

          <div class="rows" style="padding: 18px">
            <div class="stack">
              <div>
                <div class="field__label">数据导出</div>
                <div class="hint" style="margin-top: 4px">
                  导出全部条目（含解密后的账号密码）为 JSON，用于备份或迁移到其它设备。
                </div>
              </div>
              <button class="btn" type="button" @click="exportData">导出 JSON</button>
            </div>
          </div>
        </div>
      </template>

      <EntryDialog
        :open="dialogOpen"
        :entry="editing"
        :categories="store.categories"
        @close="dialogOpen = false"
        @save="save"
      />
    </main>
  </div>
</template>
