import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { GitPullRequest } from 'lucide-react'
import { INTEGRATIONS, REPO_IDS } from '@shared/integrations'
import type { RepoKind } from '@shared/types'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { errorMessage } from '@/lib/utils'
import { Button, Dialog, Field, Input, Select } from '../ui'

/** Open a pull request with the generated test project (one or many sessions). */
export function PullRequestDialog({ open, onOpenChange, sessionIds, defaultRepo }: { open: boolean; onOpenChange(v: boolean): void; sessionIds: string[]; defaultRepo?: { kind: RepoKind | null; repo?: string; baseBranch?: string; path?: string } }) {
  const { settings } = useStore()
  const kinds = (REPO_IDS as RepoKind[]).filter((k) => settings?.integrations[k]?.enabled)
  const [kind, setKind] = useState<RepoKind | ''>('')
  const [repos, setRepos] = useState<{ key: string; name: string }[]>([])
  const [repo, setRepo] = useState('')
  const [base, setBase] = useState('')
  const [path, setPath] = useState('e2e')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setKind(defaultRepo?.kind ?? kinds[0] ?? '')
    if (defaultRepo?.repo) setRepo(defaultRepo.repo)
    if (defaultRepo?.baseBranch) setBase(defaultRepo.baseBranch)
    if (defaultRepo?.path !== undefined) setPath(defaultRepo.path)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!kind) return
    api.artifacts.repos(kind).then((r) => {
      setRepos(r)
      if (!repo && r[0]) setRepo(r[0].key)
    }, () => setRepos([]))
  }, [kind]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Open a pull request"
      description={`Adds ${sessionIds.length === 1 ? 'this test' : `${sessionIds.length} tests`} as a runnable project with config and CI on a new branch.`}
      footer={
        <Button
          variant="primary"
          loading={busy}
          disabled={!kind || !repo}
          onClick={async () => {
            setBusy(true)
            try {
              const pr = await api.artifacts.pullRequest(sessionIds, kind as RepoKind, repo, base || undefined, path)
              toast.success(`Pull request #${pr.number} opened`, { action: { label: 'Open', onClick: () => void api.app.openExternal(pr.url) } })
              onOpenChange(false)
            } catch (err) {
              toast.error('Could not open the pull request', { description: errorMessage(err) })
            } finally {
              setBusy(false)
            }
          }}
        >
          <GitPullRequest /> Open pull request
        </Button>
      }
    >
      {kinds.length === 0 ? (
        <p className="text-[13px] text-muted">Connect GitHub, GitLab, Bitbucket or Azure DevOps in Settings → Integrations.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label="Provider" htmlFor="pr-kind">
            <Select id="pr-kind" value={kind} onChange={(e) => setKind(e.target.value as RepoKind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {INTEGRATIONS.find((i) => i.id === k)!.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Repository" htmlFor="pr-repo">
            {repos.length ? (
              <Select id="pr-repo" value={repo} onChange={(e) => setRepo(e.target.value)}>
                {repos.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </Select>
            ) : (
              <Input id="pr-repo" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repo" />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Base branch" htmlFor="pr-base" hint="Empty uses the default branch">
              <Input id="pr-base" value={base} onChange={(e) => setBase(e.target.value)} placeholder="main" />
            </Field>
            <Field label="Folder in repo" htmlFor="pr-path">
              <Input id="pr-path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="e2e" />
            </Field>
          </div>
        </div>
      )}
    </Dialog>
  )
}
