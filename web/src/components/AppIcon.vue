<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { accentOf, iconText, isImageIcon, resolveIconUrl } from '../utils/format';
import { analyzeIconTone, decideIconChrome, type IconTone } from '../utils/iconTone';
import { useTheme } from '../composables/useTheme';

const props = withDefaults(
  defineProps<{
    icon?: string;
    title?: string;
    size?: number;
  }>(),
  { icon: '', title: '', size: 32 }
);

const failed = ref(false);
const loaded = ref(false);
/** 图标实际色调分析结果 */
const tone = ref<IconTone | null>(null);
/** 当前生效主题（响应式，切换后自动重算底色方案） */
const { currentTheme } = useTheme();

watch(
  () => [props.icon, props.title],
  () => {
    failed.value = false;
    loaded.value = false;
    tone.value = null;
  }
);

const wantsImage = computed(() => isImageIcon(props.icon) && !failed.value);
const src = computed(() => resolveIconUrl(props.icon));
const accent = computed(() => accentOf(props.title || props.icon));
const text = computed(() => iconText(props.icon, props.title));

/**
 * 底色方案：
 * - clear  ：完全透明，站点自己的图标原样显示
 * - light  ：深色卡片上图标偏暗，垫浅底
 * - dark   ：浅色卡片上图标偏亮，垫深底
 * - accent ：读不到像素（跨域图标），保留原来的强调色渐变底，绝不让图标隐身
 */
const chrome = computed(() => {
  if (!tone.value) return { plate: 'accent', invert: false };
  return decideIconChrome(tone.value, currentTheme.value === 'dark');
});

/** 只有底色让位给图标时才淡出底色；accent 兜底要保留渐变底 */
const plateHidden = computed(() => loaded.value && chrome.value.plate === 'clear');

function onLoad(event: Event) {
  const img = event.target as HTMLImageElement;
  // 用图片自身的地址做缓存键，避免快速切换图标时把 A 的像素存到 B 的键下
  const key = img.currentSrc || img.src;
  const result = analyzeIconTone(key, img);
  // 图标本身是空的（画不出像素）：当作没有图标，退回文字图标
  if (result.kind === 'empty') {
    failed.value = true;
    return;
  }
  tone.value = result;
  loaded.value = true;
}
</script>

<template>
  <span
    class="appicon"
    :class="[
      plateHidden ? 'appicon--image' : '',
      chrome.plate === 'light' ? 'appicon--plate-light' : '',
      chrome.plate === 'dark' ? 'appicon--plate-dark' : '',
      chrome.invert ? 'appicon--invert' : '',
    ]"
    :data-tone="tone?.kind ?? ''"
    :style="{ '--icon-size': `${size}px`, '--tile-accent': accent }"
    :title="title"
  >
    <!-- 强调色底单独一层：图片就位后淡出，
         避免 favicon 自带的透明区域透出底色（蓝图标 + 黄底） -->
    <span class="appicon__bg" aria-hidden="true" />
    <!-- 文字图标垫在下面：图片还在加载或加载失败时不会露出空白色块；
         图片加载成功后隐藏，否则会从图标图片的透明像素里透出来 -->
    <span class="appicon__glyph" :class="{ 'is-hidden': loaded }">{{ text }}</span>
    <img
      v-if="wantsImage"
      class="appicon__img"
      :class="{ 'is-loaded': loaded }"
      :src="src"
      alt=""
      loading="lazy"
      @load="onLoad"
      @error="failed = true"
    />
  </span>
</template>
