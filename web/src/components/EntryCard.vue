<script setup lang="ts">
import { computed, ref } from 'vue';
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

/**
 * 凭据区默认收起。
 * 以前是登录后直接铺开，于是带密码的卡片比同行高出一截，
 * 又因为 grid 默认 stretch，整行都被它撑高，卡片高度取决于邻居。
 * 现在凭据区不渲染时卡片就是「图标 + 标题 + 标签」的自然高度，
 * 展开按钮挂在右上角不占高度，所以默认所有卡片一样高。
 */
const credOpen = ref(false);
const showCred = computed(() => props.loggedIn && props.entry.hasSecret);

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
      v-if="showCred && credOpen"
      :account="entry.account"
      :password="entry.password"
    />

    <div class="tile__tools">
      <button
        v-if="showCred"
        class="tile__key"
        :class="{ 'is-open': credOpen }"
        type="button"
        :title="credOpen ? '收起凭据' : '展开凭据'"
        :aria-label="credOpen ? '收起凭据' : '展开凭据'"
        :aria-expanded="credOpen"
        @click.stop="credOpen = !credOpen"
      >
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="5.4" cy="8" r="2.6" />
          <path d="M8 8h6.2M11.8 8v2.3M13.8 8v1.7" />
        </svg>
      </button>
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
    </div>
  </article>
</template>
