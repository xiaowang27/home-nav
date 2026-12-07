<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { accentOf, iconText, isImageIcon, resolveIconUrl } from '../utils/format';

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

watch(
  () => [props.icon, props.title],
  () => {
    failed.value = false;
    loaded.value = false;
  }
);

const wantsImage = computed(() => isImageIcon(props.icon) && !failed.value);
const src = computed(() => resolveIconUrl(props.icon));
const accent = computed(() => accentOf(props.title || props.icon));
const text = computed(() => iconText(props.icon, props.title));
</script>

<template>
  <span
    class="appicon"
    :style="{ '--icon-size': `${size}px`, '--tile-accent': accent }"
    :title="title"
  >
    <!-- 文字图标始终垫在下面：图片还在加载或加载失败时不会露出空白色块 -->
    <span class="appicon__glyph">{{ text }}</span>
    <img
      v-if="wantsImage"
      class="appicon__img"
      :class="{ 'is-loaded': loaded }"
      :src="src"
      alt=""
      loading="lazy"
      @load="loaded = true"
      @error="failed = true"
    />
  </span>
</template>
