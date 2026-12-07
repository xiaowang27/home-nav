import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';

// BASE_PATH 决定页面挂载的子路径，例如 /nav/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const base = env.VITE_BASE_PATH || '/nav/';

  return {
    base,
    plugins: [vue()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 900,
    },
    server: {
      port: 5273,
      proxy: {
        // 本地开发：前端 /nav/api -> 后端
        [`${base.replace(/\/$/, '')}/api`]: {
          target: env.VITE_API_TARGET || 'http://127.0.0.1:8787',
          changeOrigin: true,
        },
      },
    },
  };
});
