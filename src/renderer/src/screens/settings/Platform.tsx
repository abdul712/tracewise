import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Clipboard, Eye, EyeOff, FolderOpen, Puzzle, RefreshCw } from 'lucide-react'
import type { PluginInfo } from '@shared/api'
import { Badge, Button, Card, Input, Switch } from '@/components/ui'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { Row, Section } from './shared'

function CopyBlock({ text, label }: { text: string; label: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-md border border-line bg-elev p-3 font-mono text-[11.5px] leading-relaxed selectable">{text}</pre>
      <Button size="icon-sm" variant="ghost" className="absolute top-1.5 right-1.5" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success(`${label} copied`))}>
        <Clipboard />
      </Button>
    </div>
  )
}

export function PlatformSection() {
  const { settings, update } = useStore()
  const [token, setToken] = useState('')
  const [show, setShow] = useState(false)
  const [cli, setCli] = useState<{ command: string; mcpConfig: string } | null>(null)
  const [plugins, setPlugins] = useState<PluginInfo[]>([])
  const [dir, setDir] = useState('')

  useEffect(() => {
    void api.platform.cliInfo().then(setCli)
    void api.platform.plugins().then(setPlugins)
    void api.app.info().then((i) => setDir(i.pluginsDir))
  }, [])
  useEffect(() => {
    if (settings?.api.enabled) void api.platform.apiToken().then(setToken)
  }, [settings?.api.enabled])

  const a = settings!.api
  return (
    <>
      <Section title="Local REST API" description="Feed internal systems or drive Tracewise from scripts. Listens on 127.0.0.1 only and needs the bearer token.">
        <Card className="divide-y divide-line">
          <Row label="Enable the API">
            <Switch checked={a.enabled} label="Enable the API" onCheckedChange={(enabled) => void update({ api: { enabled } })} />
          </Row>
          <Row label="Port">
            <Input type="number" value={a.port} onChange={(e) => void update({ api: { port: Number(e.target.value) || 4797 } })} className="w-24" />
          </Row>
          {a.enabled && (
            <Row label="Bearer token">
              <span className="font-mono text-[12px]">{show ? token : '•'.repeat(18)}</span>
              <Button size="icon-sm" variant="ghost" aria-label={show ? 'Hide token' : 'Show token'} onClick={() => setShow(!show)}>
                {show ? <EyeOff /> : <Eye />}
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Copy token" onClick={() => void navigator.clipboard.writeText(token).then(() => toast.success('Token copied'))}>
                <Clipboard />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void api.platform.rotateApiToken().then(setToken).then(() => toast.success('New token created'))}>
                <RefreshCw /> Rotate
              </Button>
            </Row>
          )}
        </Card>
        {a.enabled && (
          <div className="mt-3">
            <CopyBlock label="Example" text={`curl -H "Authorization: Bearer ${show ? token : '<token>'}" http://127.0.0.1:${a.port}/api/v1/sessions\n\nGET  /api/v1/sessions, /sessions/:id, /sessions/:id/script?framework=cypress, /sessions/:id/report?format=pdf\nPOST /api/v1/sessions/:id/replay, /suites/:id/run, /search\nGET  /api/v1/defects, /runs, /suites, /events (server-sent events)`} />
          </div>
        )}
      </Section>

      <Section title="Command line" description="Run replays and suites from CI, export reports and generate test projects. When the app is open, the CLI uses the local API.">
        {cli && <CopyBlock label="Command" text={`${cli.command} help\n${cli.command} suite "Checkout regression"     # exit code 1 on failure\n${cli.command} export <session-id> --format pdf --out report.pdf\n${cli.command} project <session-id> --framework cypress --out ./e2e`} />}
      </Section>

      <Section title="MCP server" description="Lets AI agents such as Claude query sessions, defects, scripts and run replays. Add this to your MCP client configuration.">
        {cli && <CopyBlock label="MCP configuration" text={cli.mcpConfig} />}
      </Section>

      <Section
        title="Plugins"
        description="Plugins add hooks (on-step, on-failure, on-defect, on-export), exporters and tracker connectors. They run with full trust, like editor extensions."
        action={
          <Button size="sm" onClick={() => void api.app.openPath(dir)}>
            <FolderOpen /> Open plugins folder
          </Button>
        }
      >
        <Card className="divide-y divide-line">
          {plugins.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">No plugins. Copy a plugin folder into the plugins folder and restart. See sdk/examples in the repository.</p>}
          {plugins.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3">
              <Puzzle className="size-4 text-muted" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  {p.name} <span className="text-[11.5px] font-normal text-subtle">{p.version}</span>
                  {p.error && <Badge tone="fail">Error</Badge>}
                </div>
                <div className="truncate text-[11.5px] text-muted">{p.error ?? ([...p.exporters.map((e) => `Exporter: ${e}`), ...p.trackers.map((t) => `Tracker: ${t}`)].join(' · ') || 'Hooks only')}</div>
              </div>
              <Switch checked={p.enabled} label={`Enable ${p.name}`} onCheckedChange={(v) => void api.platform.setPluginEnabled(p.id, v).then(() => api.platform.plugins().then(setPlugins))} />
            </div>
          ))}
        </Card>
      </Section>
    </>
  )
}
