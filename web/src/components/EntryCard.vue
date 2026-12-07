<script setup lang="ts">
import { computed } from 'vue';
import type { Entry } from '../types';
import { accentOf, hostOf } from '../utils/format';
import AppIcon from './AppIcon.vue';
import CredentialTag from './CredentialTag.vue';

const props = defineProps<{
  entry: Entry;
  loggedIn: boolean;
}>();

const accent = computed(() => accentOf(props.entry.title || props.entry.url));
const host = computed(() => hostOf(props.entry.url));

function open() {
  window.open(props.entry.url, '_blank', 'noopener,noreferrer');
}

/** 把鼠标位置写进 CSS 变量，卡片上那层聚光高光就跟着指针走 */
function trackPointer(event: MouseEvent) {
  const el = event.currentTarget as HTMLElement;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
  el.style.setProperty('--my', `${event.clientY - rect.top}px`);
}
</script>

<template>
  <article
    class="tile"
    :style="{ '--tile-accent': accent }"
    tabindex="0"
    role="link"
    :aria-label="`打开 ${entry.title}`"
    @click="open"
    @mousemove="trackPointer"
    @keydown.enter.prevent="open"
    @keydown.space.prevent="open"
  >
    <div class="tile__top">
      <AppIcon :icon="entry.icon" :title="entry.title" :size="40" />
      <div class="tile__ident">
        <div class="tile__title">{{ entry.title }}</div>
        <div class="tile__host">{{ host }}</div>
      </div>
    </div>

    <p v-if="entry.description" class="tile__desc">{{ entry.description }}</p>

    <div v-if="entry.tags.length || (entry.hasSecret && !loggedIn)" class="tile__tags">
      <span v-for="tag in entry.tags" :key="tag" class="tag">{{ tag }}</span>
      <span v-if="entry.hasSecret && !loggedIn" class="tag tag--lock">凭据已隐藏</span>
    </div>

    <CredentialTag
      v-if="loggedIn && entry.hasSecret"
      :account="entry.account"
      :password="entry.password"
    />

    <a
      class="tile__go"
      :href="entry.url"
      target="_blank"
      rel="noopener noreferrer"
      title="在新标签页打开"
      aria-hidden="true"
      tabindex="-1"
      @click.stop
    >
      ↗
    </a>
  </article>
</template>
