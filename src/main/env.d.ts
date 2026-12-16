declare module '*?raw' {
  const content: string
  export default content
}

interface ImportMetaEnv {
  readonly MAIN_VITE_APTABASE_KEY?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
interface ImportMetaEnv {
  readonly MAIN_VITE_SENTRY_DSN?: string
  /** Update feed override (default: GitHub Releases). */
  readonly MAIN_VITE_UPDATE_URL?: string
}
