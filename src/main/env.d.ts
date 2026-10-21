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
  readonly MAIN_VITE_LICENSE_PUBLIC_KEY?: string
  readonly MAIN_VITE_LICENSE_SERVER?: string
  readonly MAIN_VITE_SENTRY_DSN?: string
  /** 'community' or 'pro', set by electron.vite.config.ts. */
  readonly MAIN_VITE_BUILD?: 'community' | 'pro'
  /** Update feed for the build (defaults: GitHub Releases for Community, the Pro download server for Pro). */
  readonly MAIN_VITE_UPDATE_URL?: string
}
