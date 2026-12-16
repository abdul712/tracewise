import type { RepoKind } from '@shared/types'
import { basic, connection, http, IntegrationError, trimSlash } from '@main/integrations/base'
import { githubApi } from '@main/integrations/trackers/github'
import { gitlabApi } from './trackers/gitlab'
import { azureApi } from './trackers/azuredevops'

export interface RepoFile {
  path: string
  content: string
}

export interface PullRequestInput {
  repo: string
  baseBranch?: string
  branch: string
  title: string
  body: string
  files: RepoFile[]
}

export interface PullRequestResult {
  url: string
  number: string
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')

async function github(input: PullRequestInput): Promise<PullRequestResult> {
  const api = githubApi()
  const repo = await api.call<{ default_branch: string }>(`/repos/${input.repo}`)
  const base = input.baseBranch || repo.default_branch
  const ref = await api.call<{ object: { sha: string } }>(`/repos/${input.repo}/git/ref/heads/${encodeURIComponent(base)}`)
  await api.call(`/repos/${input.repo}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${input.branch}`, sha: ref.object.sha }) })
  // One commit with every file via the Git data API.
  const tree = await api.call<{ sha: string }>(`/repos/${input.repo}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({ base_tree: ref.object.sha, tree: input.files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })) }),
  })
  const commit = await api.call<{ sha: string }>(`/repos/${input.repo}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({ message: input.title, tree: tree.sha, parents: [ref.object.sha] }),
  })
  await api.call(`/repos/${input.repo}/git/refs/heads/${encodeURIComponent(input.branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) })
  const pr = await api.call<{ html_url: string; number: number }>(`/repos/${input.repo}/pulls`, {
    method: 'POST',
    body: JSON.stringify({ title: input.title, head: input.branch, base, body: input.body }),
  })
  return { url: pr.html_url, number: String(pr.number) }
}

async function gitlab(input: PullRequestInput): Promise<PullRequestResult> {
  const api = gitlabApi()
  const id = encodeURIComponent(input.repo)
  const project = await api.call<{ default_branch: string }>(`/projects/${id}`)
  const base = input.baseBranch || project.default_branch
  const actions = []
  for (const f of input.files) {
    const exists = await api
      .call(`/projects/${id}/repository/files/${encodeURIComponent(f.path)}?ref=${encodeURIComponent(base)}`)
      .then(() => true)
      .catch(() => false)
    actions.push({ action: exists ? 'update' : 'create', file_path: f.path, content: f.content })
  }
  await api.call(`/projects/${id}/repository/commits`, { method: 'POST', body: JSON.stringify({ branch: input.branch, start_branch: base, commit_message: input.title, actions }) })
  const mr = await api.call<{ web_url: string; iid: number }>(`/projects/${id}/merge_requests`, {
    method: 'POST',
    body: JSON.stringify({ source_branch: input.branch, target_branch: base, title: input.title, description: input.body, remove_source_branch: true }),
  })
  return { url: mr.web_url, number: String(mr.iid) }
}

async function bitbucket(input: PullRequestInput): Promise<PullRequestResult> {
  const { values, secret } = connection('bitbucket')
  const auth = basic(values.username, secret)
  const base = `https://api.bitbucket.org/2.0/repositories/${input.repo}`
  const repo = await http<{ mainbranch?: { name: string } }>('Bitbucket', base, { headers: { authorization: auth } })
  const target = input.baseBranch || repo.mainbranch?.name || 'main'
  const head = await http<{ target: { hash: string } }>('Bitbucket', `${base}/refs/branches/${encodeURIComponent(target)}`, { headers: { authorization: auth } })
  const form = new FormData()
  form.append('message', input.title)
  form.append('branch', input.branch)
  form.append('parents', head.target.hash)
  for (const f of input.files) form.append(f.path, new Blob([f.content], { type: 'text/plain' }), f.path.split('/').pop())
  const res = await fetch(`${base}/src`, { method: 'POST', headers: { authorization: auth }, body: form })
  if (!res.ok) throw new IntegrationError(`Bitbucket: commit failed (${res.status}) ${await res.text()}`)
  const pr = await http<{ id: number; links: { html: { href: string } } }>('Bitbucket', `${base}/pullrequests`, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify({ title: input.title, description: input.body, source: { branch: { name: input.branch } }, destination: { branch: { name: target } }, close_source_branch: true }),
  })
  return { url: pr.links.html.href, number: String(pr.id) }
}

/** Azure Repos: repo is "Project/Repository". */
async function azure(input: PullRequestInput): Promise<PullRequestResult> {
  const api = azureApi()
  const [project, name] = input.repo.includes('/') ? input.repo.split('/') : [api.defaultProject ?? '', input.repo]
  const root = `/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(name)}`
  const repo = await api.call<{ defaultBranch: string; webUrl: string }>(`${root}?api-version=7.1`)
  const base = input.baseBranch ? `refs/heads/${input.baseBranch}` : repo.defaultBranch
  const refs = await api.call<{ value: { objectId: string }[] }>(`${root}/refs?filter=${encodeURIComponent(base.replace('refs/', ''))}&api-version=7.1`)
  const baseSha = refs.value[0]?.objectId
  if (!baseSha) throw new IntegrationError(`Azure Repos: branch ${base} not found`)
  const changes = []
  for (const f of input.files) {
    const exists = await api
      .call(`${root}/items?path=${encodeURIComponent(`/${f.path}`)}&versionDescriptor.version=${encodeURIComponent(base.replace('refs/heads/', ''))}&api-version=7.1`)
      .then(() => true)
      .catch(() => false)
    changes.push({ changeType: exists ? 'edit' : 'add', item: { path: `/${f.path}` }, newContent: { content: f.content, contentType: 'rawtext' } })
  }
  await api.call(`${root}/pushes?api-version=7.1`, {
    method: 'POST',
    body: JSON.stringify({ refUpdates: [{ name: `refs/heads/${input.branch}`, oldObjectId: baseSha }], commits: [{ comment: input.title, changes }] }),
  })
  const pr = await api.call<{ pullRequestId: number }>(`${root}/pullrequests?api-version=7.1`, {
    method: 'POST',
    body: JSON.stringify({ sourceRefName: `refs/heads/${input.branch}`, targetRefName: base, title: input.title, description: input.body }),
  })
  return { url: `${repo.webUrl}/pullrequest/${pr.pullRequestId}`, number: String(pr.pullRequestId) }
}

export async function openPullRequest(kind: RepoKind, input: PullRequestInput): Promise<PullRequestResult> {
  if (!input.repo) throw new IntegrationError('Choose a repository.')
  switch (kind) {
    case 'github':
      return github(input)
    case 'gitlab':
      return gitlab(input)
    case 'bitbucket':
      return bitbucket(input)
    case 'azuredevops':
      return azure(input)
  }
}

export async function listRepos(kind: RepoKind): Promise<{ key: string; name: string }[]> {
  switch (kind) {
    case 'github': {
      const r = await githubApi().call<{ full_name: string; permissions?: { push?: boolean } }[]>('/user/repos?per_page=100&sort=pushed')
      return r.filter((x) => x.permissions?.push !== false).map((x) => ({ key: x.full_name, name: x.full_name }))
    }
    case 'gitlab': {
      const r = await gitlabApi().call<{ path_with_namespace: string }[]>('/projects?membership=true&min_access_level=30&per_page=100')
      return r.map((x) => ({ key: x.path_with_namespace, name: x.path_with_namespace }))
    }
    case 'bitbucket': {
      const { values, secret } = connection('bitbucket')
      const r = await http<{ values: { full_name: string }[] }>('Bitbucket', 'https://api.bitbucket.org/2.0/repositories?role=contributor&pagelen=100', { headers: { authorization: basic(values.username, secret) } })
      return r.values.map((x) => ({ key: x.full_name, name: x.full_name }))
    }
    case 'azuredevops': {
      const api = azureApi()
      const r = await api.call<{ value: { name: string; project: { name: string } }[] }>('/_apis/git/repositories?api-version=7.1')
      return r.value.map((x) => ({ key: `${x.project.name}/${x.name}`, name: `${x.project.name}/${x.name}` }))
    }
  }
}

/** Queue a Jenkins job (for example after merging generated tests). */
export async function triggerJenkins(params: Record<string, string> = {}): Promise<string> {
  const { values, secret } = connection('jenkins')
  const base = trimSlash(values.baseUrl)
  const auth = basic(values.user, secret)
  const job = (values.job || '').split('/').filter(Boolean).map((j) => `job/${encodeURIComponent(j)}`).join('/')
  if (!job) throw new IntegrationError('Set the Jenkins job path in Settings → Integrations.')
  const headers: Record<string, string> = { authorization: auth }
  const crumb = await http<{ crumbRequestField: string; crumb: string }>('Jenkins', `${base}/crumbIssuer/api/json`, { headers }).catch(() => null)
  if (crumb) headers[crumb.crumbRequestField] = crumb.crumb
  const qs = new URLSearchParams(params).toString()
  const res = await fetch(`${base}/${job}/${qs ? `buildWithParameters?${qs}` : 'build'}`, { method: 'POST', headers })
  if (!res.ok && res.status !== 201) throw new IntegrationError(`Jenkins: HTTP ${res.status}`)
  return res.headers.get('location') ?? `${base}/${job}`
}
