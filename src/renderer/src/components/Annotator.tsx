import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CircleDot, Droplet, Square, Type, Undo2 } from 'lucide-react'
import type { MediaItem } from '@shared/types'
import { api } from '@/lib/api'
import { cn, errorMessage } from '@/lib/utils'
import { toast } from 'sonner'
import { Button, Dialog, Tip } from './ui'

type Tool = 'arrow' | 'box' | 'blur' | 'text' | 'callout'
interface Shape {
  tool: Tool
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  text?: string
  n?: number
}

const TOOLS: { id: Tool; label: string; icon: typeof Square; key: string }[] = [
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight, key: 'A' },
  { id: 'box', label: 'Box', icon: Square, key: 'B' },
  { id: 'blur', label: 'Blur sensitive area', icon: Droplet, key: 'U' },
  { id: 'text', label: 'Text', icon: Type, key: 'T' },
  { id: 'callout', label: 'Numbered callout', icon: CircleDot, key: 'C' },
]
const COLORS = ['#ff3b5c', '#ffb224', '#6d5efc', '#18c27a']

function drawShape(ctx: CanvasRenderingContext2D, s: Shape, img: HTMLImageElement, scale: number) {
  const lw = Math.max(3, 3 * scale)
  ctx.strokeStyle = s.color
  ctx.fillStyle = s.color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (s.tool === 'box') {
    ctx.beginPath()
    ctx.roundRect(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1), 6 * scale)
    ctx.stroke()
  } else if (s.tool === 'arrow') {
    const angle = Math.atan2(s.y2 - s.y1, s.x2 - s.x1)
    const head = 18 * scale
    ctx.beginPath()
    ctx.moveTo(s.x1, s.y1)
    ctx.lineTo(s.x2, s.y2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(s.x2, s.y2)
    ctx.lineTo(s.x2 - head * Math.cos(angle - Math.PI / 7), s.y2 - head * Math.sin(angle - Math.PI / 7))
    ctx.lineTo(s.x2 - head * Math.cos(angle + Math.PI / 7), s.y2 - head * Math.sin(angle + Math.PI / 7))
    ctx.closePath()
    ctx.fill()
  } else if (s.tool === 'blur') {
    const x = Math.min(s.x1, s.x2)
    const y = Math.min(s.y1, s.y2)
    const w = Math.abs(s.x2 - s.x1)
    const h = Math.abs(s.y2 - s.y1)
    if (w < 2 || h < 2) return
    // Pixelate from the original image so blurred content cannot be recovered.
    const block = Math.max(8, Math.round(12 * scale))
    const tmp = document.createElement('canvas')
    tmp.width = Math.max(1, Math.round(w / block))
    tmp.height = Math.max(1, Math.round(h / block))
    tmp.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, tmp.width, tmp.height)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, x, y, w, h)
    ctx.imageSmoothingEnabled = true
  } else if (s.tool === 'text' && s.text) {
    const size = Math.round(18 * scale)
    ctx.font = `600 ${size}px Inter Variable, system-ui, sans-serif`
    const pad = 6 * scale
    const w = ctx.measureText(s.text).width
    ctx.fillStyle = s.color
    ctx.beginPath()
    ctx.roundRect(s.x1, s.y1 - size - pad, w + pad * 2, size + pad * 2, 5 * scale)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillText(s.text, s.x1 + pad, s.y1 - pad / 2)
  } else if (s.tool === 'callout') {
    const r = 14 * scale
    ctx.beginPath()
    ctx.arc(s.x1, s.y1, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = `700 ${Math.round(15 * scale)}px Inter Variable, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(s.n), s.x1, s.y1 + 1)
    ctx.textAlign = 'start'
    ctx.textBaseline = 'alphabetic'
  }
}

export function Annotator({
  open,
  onOpenChange,
  mediaId,
  sessionId,
  stepId,
  onSaved,
}: {
  open: boolean
  onOpenChange(v: boolean): void
  mediaId: string | null
  sessionId: string
  stepId?: string
  onSaved(item: MediaItem): void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [shapes, setShapes] = useState<Shape[]>([])
  const [draft, setDraft] = useState<Shape | null>(null)
  const [tool, setTool] = useState<Tool>('arrow')
  const [color, setColor] = useState(COLORS[0])
  const [textAt, setTextAt] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !mediaId) return
    setShapes([])
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => setImg(image)
    image.src = api.media.url(mediaId)
  }, [open, mediaId])

  const scale = img ? Math.max(1, img.naturalWidth / 1200) : 1

  const render = useCallback(() => {
    const c = canvas.current
    if (!c || !img) return
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    for (const s of [...shapes, ...(draft ? [draft] : [])]) drawShape(ctx, s, img, scale)
  }, [img, shapes, draft, scale])

  useEffect(render, [render])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (textAt) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        setShapes((s) => s.slice(0, -1))
        return
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase())
      if (t && !e.metaKey && !e.ctrlKey) setTool(t.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, textAt])

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * img!.naturalWidth, y: ((e.clientY - r.top) / r.height) * img!.naturalHeight, cx: e.clientX - r.left, cy: e.clientY - r.top }
  }

  const onDown = (e: React.PointerEvent) => {
    if (!img) return
    const p = point(e)
    if (tool === 'callout') {
      const n = shapes.filter((s) => s.tool === 'callout').length + 1
      setShapes((s) => [...s, { tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, n }])
      return
    }
    if (tool === 'text') {
      setTextAt(p)
      setText('')
      return
    }
    ;(e.target as Element).setPointerCapture(e.pointerId)
    setDraft({ tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color })
  }
  const onMove = (e: React.PointerEvent) => {
    if (!draft) return
    const p = point(e)
    setDraft({ ...draft, x2: p.x, y2: p.y })
  }
  const onUp = () => {
    if (draft && (Math.abs(draft.x2 - draft.x1) > 4 || Math.abs(draft.y2 - draft.y1) > 4)) setShapes((s) => [...s, draft])
    setDraft(null)
  }

  async function save() {
    if (!canvas.current) return
    setSaving(true)
    try {
      const base64 = canvas.current.toDataURL('image/png').split(',')[1]
      const item = await api.media.saveAnnotated(sessionId, stepId, base64)
      onSaved(item)
      onOpenChange(false)
    } catch (err) {
      toast.error('Could not save the annotation', { description: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Annotate screenshot"
      className="w-[min(1180px,calc(100vw-48px))]"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={saving} disabled={!shapes.length}>
            Save annotated copy
          </Button>
        </>
      }
    >
      <div className="mb-3 flex items-center gap-1">
        <div className="flex gap-0.5 rounded-md border border-line bg-elev p-0.5" role="toolbar" aria-label="Annotation tools">
          {TOOLS.map(({ id, label, icon: Icon, key }) => (
            <Tip key={id} content={<>{label} <span className="opacity-60">{key}</span></>}>
              <button
                aria-label={label}
                aria-pressed={tool === id}
                onClick={() => setTool(id)}
                className={cn('grid size-7 place-items-center rounded-sm transition-colors', tool === id ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-hover hover:text-fg')}
              >
                <Icon className="size-4" />
              </button>
            </Tip>
          ))}
        </div>
        <div className="ml-2 flex gap-1.5" role="radiogroup" aria-label="Colour">
          {COLORS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={color === c}
              aria-label={`Colour ${c}`}
              onClick={() => setColor(c)}
              className={cn('size-5 rounded-full ring-offset-2 ring-offset-panel transition-shadow', color === c && 'ring-2 ring-fg')}
              style={{ background: c }}
            />
          ))}
        </div>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => setShapes((s) => s.slice(0, -1))} disabled={!shapes.length}>
          <Undo2 /> Undo
        </Button>
      </div>
      <div className="relative overflow-hidden rounded-md border border-line bg-hover">
        <canvas
          ref={canvas}
          className={cn('block h-auto w-full touch-none', tool === 'text' ? 'cursor-text' : 'cursor-crosshair')}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          aria-label="Screenshot canvas"
        />
        {textAt && (
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && text.trim()) {
                setShapes((s) => [...s, { tool: 'text', x1: textAt.x, y1: textAt.y, x2: textAt.x, y2: textAt.y, color, text: text.trim() }])
                setTextAt(null)
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setTextAt(null)
              }
            }}
            onBlur={() => setTextAt(null)}
            placeholder="Type, then Enter"
            className="absolute rounded-sm border border-accent bg-panel px-1.5 py-0.5 text-[13px] shadow-md outline-none"
            style={{ left: textAt.cx, top: textAt.cy - 28 }}
          />
        )}
      </div>
    </Dialog>
  )
}
