/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public origin of the API. Empty means same origin (the default). */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
