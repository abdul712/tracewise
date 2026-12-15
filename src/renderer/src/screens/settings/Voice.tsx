import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Download, Trash2 } from 'lucide-react'
import { SPEECH_MODELS, type SpeechDownloadProgress, type SpeechModelStatus } from '@shared/speech'
import type { RealtimeVoiceProvider } from '@shared/types'
import { COMMAND_EXAMPLES } from '@shared/voice'
import { Gate } from '@/components/Gate'
import { Badge, Button, Card, Input, Select, Switch } from '@/components/ui'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { errorMessage } from '@/lib/utils'
import { Row, Section } from './shared'

const REALTIME: Record<RealtimeVoiceProvider, { label: string; models: string[]; host: string }> = {
  openai: { label: 'OpenAI Realtime', models: ['gpt-realtime', 'gpt-realtime-mini'], host: 'api.openai.com' },
  gemini: { label: 'Google Gemini Live', models: ['gemini-live-2.5-flash-preview', 'gemini-2.5-flash-native-audio-preview-09-2025'], host: 'generativelanguage.googleapis.com' },
  phonic: { label: 'Phonic', models: ['phonic-1.1', 'phonic-1'], host: 'api.phonic.ai' },
}

export function VoiceSection() {
  const { settings, update } = useStore()
  const v = settings!.voice
  const [models, setModels] = useState<SpeechModelStatus[]>([])
  const [progress, setProgress] = useState<Record<string, SpeechDownloadProgress>>({})
  const [testing, setTesting] = useState(false)

  const refresh = () => void api.speech.models().then(setModels)
  useEffect(() => {
    refresh()
    return api.on('speech:progress', (p) => {
      const e = p as SpeechDownloadProgress
      setProgress((all) => ({ ...all, [e.id]: e }))
      if (e.done) refresh()
    })
  }, [])

  async function download(id: string) {
    setProgress((all) => ({ ...all, [id]: { id, loaded: 0, total: 0, done: false } }))
    try {
      await api.speech.download(id)
      toast.success('Speech model ready. It works offline from now on.')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function remove(id: string) {
    await api.speech.remove(id)
    refresh()
  }

  async function testRealtime() {
    setTesting(true)
    try {
      const r = await api.voice.testRealtime()
      if (r.ok) toast.success(r.message)
      else toast.error(r.message)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setTesting(false)
    }
  }

  const status = (id: string) => models.find((m) => m.id === id)
  const selectedInstalled = status(v.localModel)?.installed

  return (
    <>
      <Section
        title="Voice commands"
        description={
          <>
            While recording, press the voice button in the recorder bar (or the shortcut in Settings → Shortcuts), say what to do, then press it again. Tracewise does it in the page and records it as a normal step. You can also type commands.
          </>
        }
      >
        <Card className="divide-y divide-line">
          <Row label="Speech-to-text" hint={v.engine === 'local' ? 'Runs on this computer. Free, private and offline once the model is downloaded.' : 'Uses the "Voice transcription" model in Settings → AI models, with your own API key.'}>
            <Select value={v.engine} onChange={(e) => void update({ voice: { engine: e.target.value as 'local' | 'cloud' } })} className="w-48" aria-label="Speech-to-text engine">
              <option value="local">On this computer</option>
              <option value="cloud">AI provider (your key)</option>
            </Select>
          </Row>
          {v.engine === 'local' && (
            <Row label="Model" hint={selectedInstalled ? 'Downloaded.' : 'Download it below before the first command.'}>
              <Select value={v.localModel} onChange={(e) => void update({ voice: { localModel: e.target.value } })} className="w-48" aria-label="Speech model">
                {SPEECH_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Row>
          )}
          {v.engine === 'local' && v.localModel.startsWith('whisper') && (
            <Row label="Language" hint="A language code such as en, es, de or fr. Leave empty to detect it.">
              <Input value={v.language} onChange={(e) => void update({ voice: { language: e.target.value.trim().toLowerCase() } })} className="w-24" aria-label="Spoken language" />
            </Row>
          )}
        </Card>
        <p className="mt-3 text-[12px] text-muted">
          Try: {COMMAND_EXAMPLES.slice(0, 7).map((c, i) => (
            <span key={c}>
              {i > 0 && ' · '}“{c}”
            </span>
          ))}
        </p>
      </Section>

      {v.engine === 'local' && (
        <Section title="Speech models" description="Open-source models from Hugging Face. They are downloaded once and kept on this computer; your voice never leaves it.">
          <Card className="divide-y divide-line">
            {SPEECH_MODELS.map((m) => {
              const s = status(m.id)
              const p = progress[m.id]
              const busy = p && !p.done
              return (
                <div key={m.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[13px]">
                      {m.label}
                      <Badge>{m.languages === 'english' ? 'English' : 'Multilingual'}</Badge>
                      <Badge>{m.license}</Badge>
                      {v.localModel === m.id && <Badge tone="accent">Selected</Badge>}
                    </div>
                    <div className="mt-0.5 text-[12px] text-muted">
                      {m.note} {s?.installed ? `${Math.round(s.bytes / 1e6)} MB on disk.` : `About ${m.sizeMb} MB.`}
                      {busy && p.total > 0 && ` Downloading ${Math.round((p.loaded / p.total) * 100)}%…`}
                      {p?.error && <span className="text-fail"> {p.error}</span>}
                    </div>
                  </div>
                  {s?.installed ? (
                    <Button variant="ghost" size="sm" onClick={() => void remove(m.id)} aria-label={`Remove ${m.label}`}>
                      <Trash2 className="size-3.5" /> Remove
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" loading={busy} onClick={() => void download(m.id)}>
                      <Download className="size-3.5" /> Download
                    </Button>
                  )}
                </div>
              )
            })}
          </Card>
        </Section>
      )}

      <Gate feature="voiceAgent" title="The voice agent is in Tracewise Pro" body="Say what you want in your own words (“log in as the standard user and add two items to the cart”) and an AI model works out the steps. Uses the Voice agent model in Settings → AI models.">
        <Section title="Voice agent" description="Requests the built-in commands do not understand go to an AI model (Settings → AI models → Voice agent) that reads the page and works out the steps. Every step is recorded as usual.">
          <Card className="divide-y divide-line">
            <Row label="Understand free-form requests" hint="Without a model, only the built-in commands work.">
              <Switch checked={v.agent} onCheckedChange={(on) => void update({ voice: { agent: on } })} label="Voice agent" />
            </Row>
          </Card>
        </Section>
      </Gate>

      <Gate feature="handsFree" title="Hands-free voice is in Tracewise Pro">
        <Section title="Hands-free" description="Press the voice button once and keep talking. Each phrase runs after a short pause; press the button again to stop listening.">
          <Card className="divide-y divide-line">
            <Row label="Listen continuously">
              <Switch checked={v.handsFree} onCheckedChange={(on) => void update({ voice: { handsFree: on } })} label="Hands-free" />
            </Row>
            <Row label="Pause that ends a phrase" hint="Longer suits slower speech; shorter feels quicker.">
              <Select value={String(v.silenceMs)} onChange={(e) => void update({ voice: { silenceMs: Number(e.target.value) } })} className="w-32" aria-label="Pause length">
                <option value="600">0.6 s</option>
                <option value="900">0.9 s</option>
                <option value="1300">1.3 s</option>
                <option value="1800">1.8 s</option>
              </Select>
            </Row>
          </Card>
        </Section>
      </Gate>

      <Gate feature="realtimeVoice" title="Realtime voice is in Tracewise Pro">
        <Section
          title="Realtime voice (speech-to-speech)"
          description="Talk to a speech-to-speech model that hears you, acts in the page through Tracewise's commands and can answer out loud. You pay the service directly: add its API key in Settings → Integrations (Realtime voice)."
        >
          <Card className="divide-y divide-line">
            <Row label="Use realtime voice" hint="Replaces push-to-talk and hands-free while it is on.">
              <Switch checked={v.realtime.enabled} onCheckedChange={(on) => void update({ voice: { realtime: { enabled: on } } })} label="Realtime voice" />
            </Row>
            <Row label="Service">
              <Select
                value={v.realtime.provider}
                onChange={(e) => {
                  const provider = e.target.value as RealtimeVoiceProvider
                  void update({ voice: { realtime: { provider, model: REALTIME[provider].models[0] } } })
                }}
                className="w-48"
                aria-label="Realtime service"
              >
                {Object.entries(REALTIME).map(([id, r]) => (
                  <option key={id} value={id}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Row>
            <Row label="Model" hint={`Sent to ${REALTIME[v.realtime.provider].host}.`}>
              <Input value={v.realtime.model} onChange={(e) => void update({ voice: { realtime: { model: e.target.value } } })} className="w-64" aria-label="Realtime model" list="realtime-models" />
              <datalist id="realtime-models">
                {REALTIME[v.realtime.provider].models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Row>
            <Row label="Spoken replies" hint="Off: the service only acts and the recorder bar shows its replies as text.">
              <Switch checked={v.realtime.voiceReplies} onCheckedChange={(on) => void update({ voice: { realtime: { voiceReplies: on } } })} label="Spoken replies" />
            </Row>
            <Row label="Connection">
              <Button variant="outline" size="sm" loading={testing} onClick={() => void testRealtime()}>
                Test
              </Button>
            </Row>
          </Card>
        </Section>
      </Gate>
    </>
  )
}
