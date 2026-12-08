import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 后端地址默认取本文件里写的端口，起服务时可以用 VITE_PROXY_TARGET 覆盖，
// 这样换端口调试或做启动探针时前端不用改代码。
const proxyTarget = process.env.VITE_PROXY_TARGET ?? 'http://127.0.0.1:8000'

// 发布构建版本：由 deploy 脚本注入（BUILD_VERSION=build-a 等）。
// 每个版本的产物放在独立的 releases/<版本> 目录，资源 URL 带版本前缀，
// 多版本并存时旧标签继续用旧资源，新标签用当前发布，互不覆盖。
const buildVersion = process.env.BUILD_VERSION ?? 'dev'
const isRelease = buildVersion !== 'dev'

export default defineConfig({
  plugins: [vue()],
  // 发布构建挂在 /releases/<版本>/ 下；dev server 保持根路径不变。
  base: isRelease ? `/releases/${buildVersion}/` : '/',
  define: {
    __BUILD_VERSION__: JSON.stringify(buildVersion),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: isRelease ? `dist/releases/${buildVersion}` : 'dist',
    sourcemap: false,
    // 生成资源清单，发布服务用它核对某个版本是否完整（缺资源即不整版提供）。
    manifest: true,
  },
})
