<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import type { Category, Entry, EntryPayload } from '../types';
import AppIcon from './AppIcon.vue';
import { api } from '../api/client';
import { useToast } from '../composables/useToast';

const props = defineProps<{
  open: boolean;
  entry: Entry | null;
  categories: Category[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'save', payload: EntryPayload): void;
}>();

const toast = useToast();

const form = reactive({
  title: '',
  url: '',
  categoryId: null as number | null,
  account: '',
  password: '',
  description: '',
  icon: '',
  tags: '',
});

const showPassword = ref(true);
const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const fetching = ref(false);

watch(
  () => [props.open, props.entry] as const,
  () => {
    if (!props.open) return;
    const e = props.entry;
    form.title = e?.title ?? '';
    form.url = e?.url ?? '';
    form.categoryId = e?.categoryId ?? null;
    form.account = e?.account ?? '';
    form.password = e?.password ?? '';
    form.description = e?.description ?? '';
    form.icon = e?.icon ?? '';
    form.tags = (e?.tags ?? []).join(', ');
  },
  { immediate: true }
);

function submit() {
  if (!form.title.trim() || !form.url.trim()) return;
  emit('save', {
    title: form.title.trim(),
    url: form.url.trim(),
    categoryId: form.categoryId,
    account: form.account,
    password: form.password,
    description: form.description.trim(),
    icon: form.icon.trim(),
    tags: form.tags,
  });
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > 512 * 1024) {
    toast.error('图片不能超过 512KB');
    input.value = '';
    return;
  }
  uploading.value = true;
  try {
    const data = await readAsDataURL(file);
    const res = await api.post<{ icon: string }>('/icons/upload', {
      filename: file.name,
      data,
    });
    form.icon = res.icon;
    toast.ok('图标已上传');
  } catch (err: any) {
    toast.error(err?.message || '上传失败');
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function autoFetch() {
  if (!form.url.trim()) {
    toast.error('请先填写访问地址');
    return;
  }
  fetching.value = true;
  try {
    const res = await api.post<{ icon: string; source: string }>('/icons/fetch', {
      url: form.url,
    });
    form.icon = res.icon;
    toast.ok('已获取站点图标');
  } catch (err: any) {
    toast.error(err?.message || '获取失败');
  } finally {
    fetching.value = false;
  }
}
</script>

<template>
  <div v-if="open" class="modal" @click.self="emit('close')">
    <div class="modal__panel" role="dialog" aria-modal="true">
      <h3 class="modal__title">{{ entry ? '编辑条目' : '新建条目' }}</h3>
      <p class="modal__sub">书签和私有服务在这里是同一种东西：一个可以跳转的地址。</p>

      <form class="form-grid" @submit.prevent="submit">
        <div class="field span-2">
          <label class="field__label" for="f-title">标题</label>
          <input id="f-title" v-model="form.title" class="input" placeholder="例如：Jupyter" required />
        </div>

        <div class="field span-2">
          <label class="field__label" for="f-url">访问地址</label>
          <input
            id="f-url"
            v-model="form.url"
            class="input mono"
            placeholder="https://192.168.1.10:8888 或 github.com"
            required
          />
          <span class="hint">不写协议时默认补 http://</span>
        </div>

        <div class="field">
          <label class="field__label" for="f-cat">分类</label>
          <select id="f-cat" v-model="form.categoryId" class="select">
            <option :value="null">未分类</option>
            <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </div>

        <div class="field">
          <label class="field__label" for="f-tags">标签</label>
          <input id="f-tags" v-model="form.tags" class="input" placeholder="逗号分隔，例如：常用, 内网" />
        </div>

        <div class="field span-2">
          <span class="field__label">图标</span>
          <div class="iconpick">
            <div class="iconpick__preview">
              <AppIcon :icon="form.icon" :title="form.title || form.url" :size="52" />
            </div>
            <div class="iconpick__body">
              <input
                v-model="form.icon"
                class="input"
                placeholder="一个字符、emoji，或图片链接（https://…）"
              />
              <div class="iconpick__buttons">
                <button class="btn btn--sm" type="button" :disabled="uploading" @click="fileInput?.click()">
                  {{ uploading ? '上传中…' : '上传图片' }}
                </button>
                <button
                  class="btn btn--sm"
                  type="button"
                  :disabled="fetching || !form.url.trim()"
                  @click="autoFetch"
                >
                  {{ fetching ? '获取中…' : '从地址自动获取' }}
                </button>
                <button v-if="form.icon" class="btn btn--ghost btn--sm" type="button" @click="form.icon = ''">
                  清除
                </button>
              </div>
              <span class="hint">
                留空则用标题首字生成色块图标。图片支持 PNG / JPG / GIF / WEBP / ICO / SVG，单张不超过 512KB。
              </span>
            </div>
          </div>
          <input
            ref="fileInput"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,image/x-icon,image/svg+xml"
            hidden
            @change="onFile"
          />
        </div>

        <div class="field">
          <label class="field__label" for="f-acc">账号</label>
          <input id="f-acc" v-model="form.account" class="input mono" placeholder="登录这个服务用的账号" />
        </div>

        <div class="field">
          <div class="field__head">
            <label class="field__label" for="f-pwd">密码</label>
            <button class="linkbtn" type="button" @click="showPassword = !showPassword">
              {{ showPassword ? '隐藏' : '显示' }}
            </button>
          </div>
          <input
            id="f-pwd"
            v-model="form.password"
            class="input mono"
            :type="showPassword ? 'text' : 'password'"
            placeholder="加密存储，仅登录后可见"
          />
        </div>

        <div class="field span-2">
          <label class="field__label" for="f-desc">描述</label>
          <textarea id="f-desc" v-model="form.description" class="textarea" rows="2" placeholder="备注，可留空" />
        </div>

        <div class="modal__actions span-2">
          <button class="btn" type="button" @click="emit('close')">取消</button>
          <button class="btn btn--primary" type="submit">{{ entry ? '保存修改' : '创建条目' }}</button>
        </div>
      </form>
    </div>
  </div>
</template>
