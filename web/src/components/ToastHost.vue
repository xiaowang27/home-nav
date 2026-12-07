<script setup lang="ts">
import { useToast } from '../composables/useToast';

const { items } = useToast();
</script>

<template>
  <div class="toasts">
    <div v-for="t in items" :key="t.id" class="toast" :class="`toast--${t.kind}`">{{ t.text }}</div>
  </div>
</template>
