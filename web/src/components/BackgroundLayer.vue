<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useSettingsStore } from '../stores/settings';
import { resolveIconUrl } from '../utils/format';

const store = useSettingsStore();

onMounted(() => {
  store.fetchSettings();
});

const preset = computed(() => {
  const bg = store.settings.background || '';
  return bg.startsWith('preset:') ? bg.slice(7) : '';
});

const imageUrl = computed(() => {
  const bg = store.settings.background || '';
  if (!bg || bg.startsWith('preset:')) return '';
  return resolveIconUrl(bg);
});
</script>

<template>
  <div class="bg" aria-hidden="true">
    <div class="bg__base" :class="preset ? `bg--${preset}` : ''" />
    <div
      v-if="imageUrl"
      class="bg__image"
      :style="{
        backgroundImage: `url(${imageUrl})`,
        filter: store.settings.backgroundBlur ? `blur(${store.settings.backgroundBlur}px)` : 'none',
      }"
    />
    <div
      v-if="imageUrl"
      class="bg__scrim"
      :style="{ opacity: store.settings.backgroundDim / 100 }"
    />
    <div class="bg__vignette" />
    <div class="bg__scan" />
  </div>
</template>
