/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string
  readonly VITE_APP_NAME?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** 发布构建版本，由 vite.config.ts 的 define 注入；开发模式为 "dev"。 */
declare const __BUILD_VERSION__: string
