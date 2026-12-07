<script setup lang="ts">
import { ref } from 'vue';
import { copyText, useToast } from '../composables/useToast';

const props = defineProps<{
  account?: string;
  password?: string;
}>();

const toast = useToast();
const showAccount = ref(false);
const showPassword = ref(false);

async function copy(value: string, label: string) {
  const ok = await copyText(value);
  if (ok) toast.ok(`${label}已复制`);
  else toast.error('复制失败，请手动选中复制');
}
</script>

<template>
  <div class="cred">
    <div v-if="props.account" class="cred__row">
      <span class="cred__key">账号</span>
      <span class="cred__value" :class="{ 'is-hidden': !showAccount }">{{
        showAccount ? props.account : '••••••••'
      }}</span>
      <span class="cred__actions">
        <button
          class="iconbtn"
          type="button"
          :title="showAccount ? '隐藏账号' : '显示账号'"
          @click.stop="showAccount = !showAccount"
        >
          {{ showAccount ? '隐藏' : '显示' }}
        </button>
        <button class="iconbtn" type="button" title="复制账号" @click.stop="copy(props.account, '账号')">
          复制
        </button>
      </span>
    </div>

    <div v-if="props.password" class="cred__row">
      <span class="cred__key">密码</span>
      <span class="cred__value" :class="{ 'is-hidden': !showPassword }">{{
        showPassword ? props.password : '••••••••'
      }}</span>
      <span class="cred__actions">
        <button
          class="iconbtn"
          type="button"
          :title="showPassword ? '隐藏密码' : '显示密码'"
          @click.stop="showPassword = !showPassword"
        >
          {{ showPassword ? '隐藏' : '显示' }}
        </button>
        <button
          class="iconbtn"
          type="button"
          title="复制密码"
          @click.stop="copy(props.password, '密码')"
        >
          复制
        </button>
      </span>
    </div>
  </div>
</template>
