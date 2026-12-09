/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the API server when it is not served from the same origin (e.g. https://api.example.com). */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
