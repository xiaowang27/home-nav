<script setup lang="ts">
import BrandMark from './BrandMark.vue';

export interface RailItem {
  key: string;
  name: string;
  count?: number;
}

defineProps<{
  items: RailItem[];
  activeKey: string;
  footNote?: string;
}>();

const emit = defineEmits<{ (e: 'select', key: string): void }>();
</script>

<template>
  <aside class="rail">
    <BrandMark />

    <div>
      <div class="rail__label">分类</div>
      <div class="rail__group" role="tablist">
        <button
          v-for="item in items"
          :key="item.key"
          class="rail__item"
          :class="{ 'is-active': item.key === activeKey }"
          role="tab"
          :aria-selected="item.key === activeKey"
          @click="emit('select', item.key)"
        >
          <span>{{ item.name }}</span>
          <span v-if="item.count !== undefined" class="rail__count">{{ item.count }}</span>
        </button>
      </div>
    </div>

    <div v-if="footNote" class="rail__foot">
      <div>{{ footNote }}</div>
    </div>
  </aside>
</template>
