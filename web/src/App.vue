<script setup lang="ts">
import { RouterView } from 'vue-router';
import BackgroundLayer from './components/BackgroundLayer.vue';
import ToastHost from './components/ToastHost.vue';
</script>

<template>
  <BackgroundLayer />
  <RouterView />
  <ToastHost />
</template>
