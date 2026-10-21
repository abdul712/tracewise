import { useEffect } from 'react'

/**
 * Hidden window used by screen mode: reads the primary display and streams JPEG frames
 * (≈4 per second) to the main process for step screenshots, OCR and video.
 */
export function ScreenCapture() {
  useEffect(() => {
    let stopped = false
    let stream: MediaStream | null = null
    void (async () => {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 8 }, audio: false })
      const video = document.createElement('video')
      video.muted = true
      video.srcObject = stream
      await video.play()
      const scale = Math.min(1, 1920 / video.videoWidth)
      const w = Math.round(video.videoWidth * scale)
      const h = Math.round(video.videoHeight * scale)
      const canvas = new OffscreenCanvas(w, h)
      const ctx = canvas.getContext('2d')!
      const tick = async () => {
        if (stopped) return
        ctx.drawImage(video, 0, 0, w, h)
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 })
        window.tracewise.screenFrame(await blob.arrayBuffer(), Date.now(), w, h)
        setTimeout(() => void tick(), 250)
      }
      void tick()
    })()
    return () => {
      stopped = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  return null
}
