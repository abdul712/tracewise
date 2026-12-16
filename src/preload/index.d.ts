import type { TracewiseApi } from '../shared/api'

declare global {
  interface Window {
    tracewise: TracewiseApi & { expandBar(expanded: boolean): void; screenFrame(data: ArrayBuffer, ts: number, width: number, height: number): void }
  }
}
