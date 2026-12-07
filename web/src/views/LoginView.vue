<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import BrandMark from '../components/BrandMark.vue';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();

const username = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  if (busy.value) return;
  error.value = '';
  busy.value = true;
  try {
    await auth.login(username.value.trim(), password.value);
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    router.push(redirect);
  } catch (err: any) {
    error.value = err?.message || '登录失败';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="login">
    <form class="login__panel" @submit.prevent="submit">
      <BrandMark :size="30" />
      <h1 class="login__title">欢迎回来</h1>
      <p class="login__sub">登录后可以看到你为每个服务保存的账号和密码。</p>

      <div v-if="error" class="alert">{{ error }}</div>

      <div class="login__form">
        <div class="field">
          <label class="field__label" for="l-user">账号</label>
          <input id="l-user" v-model="username" class="input mono" autocomplete="username" required />
        </div>

        <div class="field">
          <label class="field__label" for="l-pass">密码</label>
          <input
            id="l-pass"
            v-model="password"
            class="input mono"
            type="password"
            autocomplete="current-password"
            required
          />
        </div>

        <button class="btn btn--primary" type="submit" :disabled="busy">
          {{ busy ? '登录中…' : '登录' }}
        </button>
      </div>

      <p class="hint" style="margin-top: 20px">
        默认账号 <span class="mono">admin</span>，初始密码见部署说明；登录后可在「管理 → 账户」里修改。
      </p>

      <p style="margin-top: 14px">
        <RouterLink class="hint" to="/">← 返回导航</RouterLink>
      </p>
    </form>
  </div>
</template>
