<script setup lang="ts">
withDefaults(defineProps<{ size?: number; tagline?: string }>(), { size: 26, tagline: '私有云导航' });
</script>

<template>
  <div class="brand">
    <svg
      class="brand__logo"
      :style="{ width: `${size}px`, height: `${size}px` }"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect width="24" height="24" rx="7" fill="currentColor" />
      <path
        d="M8.6 15.4 15.4 8.6M15.4 8.6h-4.9M15.4 8.6v4.9"
        stroke="#fff"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
    </svg>
    <div class="brand__text">
      <span class="brand__mark">Home-Nav</span>
      <span v-if="tagline" class="brand__sub">{{ tagline }}</span>
    </div>
  </div>
</template>
