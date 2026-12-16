import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const run = require('../.github/scripts/cla.js') as ((args: unknown) => Promise<void>) & { SIGN_PHRASE: string }

type Commit = { author: { login: string; id: number } | null; commit: { author: { name: string; email: string } } }

/** An in-memory stand-in for the parts of the GitHub API the CLA script uses. */
function fakeGitHub(opts: { prAuthor: { login: string; id: number }; commits: Commit[]; signed?: unknown[]; noFile?: boolean; noBranch?: boolean }) {
  const state = {
    file: opts.noFile || opts.noBranch ? null : { list: opts.signed ?? [], sha: 'sha1' },
    branch: !opts.noBranch,
    createdRefs: [] as { ref: string; sha: string }[],
    statuses: [] as { state: string; description: string; context: string }[],
    comments: [] as { id: number; body: string; user: { login: string } }[],
    writes: 0,
    listedHeads: [] as string[],
  }
  const rest = {
    pulls: {
      get: async () => ({ data: { user: opts.prAuthor, head: { sha: 'headsha' } } }),
      listCommits: 'listCommits',
      list: async (p: { head: string }) => {
        state.listedHeads.push(p.head)
        return { data: [{ number: 7, head: { sha: 'forksha' } }] }
      },
    },
    repos: {
      getContent: async () => {
        if (!state.file) throw Object.assign(new Error('Not Found'), { status: 404 })
        return { data: { sha: state.file.sha, content: Buffer.from(JSON.stringify({ signedContributors: state.file.list })).toString('base64') } }
      },
      get: async () => ({ data: { default_branch: 'main' } }),
      createOrUpdateFileContents: async (p: { content: string; branch: string; path: string }) => {
        expect(p.branch).toBe('cla-signatures')
        if (!state.branch) throw Object.assign(new Error('Branch not found'), { status: 404 })
        expect(p.path).toBe('signatures/cla.json')
        state.file = { list: JSON.parse(Buffer.from(p.content, 'base64').toString('utf8')).signedContributors, sha: 'sha' + ++state.writes }
      },
      createCommitStatus: async (p: { state: string; description: string; context: string }) => void state.statuses.push(p),
    },
    git: {
      getRef: async (p: { ref: string }) => {
        if (p.ref === 'heads/main') return { data: { object: { sha: 'mainsha' } } }
        if (p.ref === 'heads/cla-signatures' && state.branch) return { data: { object: { sha: 'clasha' } } }
        throw Object.assign(new Error('Not Found'), { status: 404 })
      },
      createRef: async (p: { ref: string; sha: string }) => {
        state.createdRefs.push(p)
        state.branch = true
      },
    },
    issues: {
      listComments: 'listComments',
      createComment: async (p: { body: string }) => void state.comments.push({ id: state.comments.length + 1, body: p.body, user: { login: 'github-actions[bot]' } }),
      updateComment: async (p: { comment_id: number; body: string }) => {
        state.comments.find((c) => c.id === p.comment_id)!.body = p.body
      },
    },
  }
  const github = {
    rest,
    paginate: async (method: string) => (method === 'listCommits' ? opts.commits : state.comments),
  }
  return { github, state }
}

const core = { info: () => undefined }
const repo = { owner: 'abdul712', repo: 'tracewise' }
const commitBy = (login: string, id: number): Commit => ({ author: { login, id }, commit: { author: { name: login, email: `${login}@example.com` } } })
const prOpened = { eventName: 'pull_request_target', repo, payload: { action: 'opened', pull_request: { number: 7 } } }
const comment = (body: string, user: { login: string; id: number }) => ({
  eventName: 'issue_comment',
  repo,
  payload: { issue: { number: 7, pull_request: {} }, comment: { id: 99, body, user, created_at: '2026-12-16T00:00:00Z' }, repository: { id: 1 } },
})

describe('CLA check', () => {
  const alice = { login: 'alice', id: 101 }

  it('fails and explains how to sign when a contributor has not signed', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)] })
    await run({ github, context: prOpened, core })
    expect(state.statuses.at(-1)).toMatchObject({ context: 'CLA', state: 'failure' })
    expect(state.comments).toHaveLength(1)
    expect(state.comments[0].body).toContain(run.SIGN_PHRASE)
    expect(state.comments[0].body).toContain('@alice')
  })

  it('records the signature on the cla-signatures branch and passes', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)] })
    await run({ github, context: prOpened, core })
    await run({ github, context: comment(run.SIGN_PHRASE, alice), core })
    expect(state.file!.list).toEqual([expect.objectContaining({ name: 'alice', id: 101, pullRequestNo: 7 })])
    expect(state.statuses.at(-1)).toMatchObject({ state: 'success' })
    expect(state.comments).toHaveLength(1)
    expect(state.comments[0].body).toContain('All contributors have signed')
  })

  it('ignores the sentence from someone who is not a contributor to the PR', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)] })
    await run({ github, context: comment(run.SIGN_PHRASE, { login: 'mallory', id: 666 }), core })
    expect(state.writes).toBe(0)
    expect(state.statuses.at(-1)).toMatchObject({ state: 'failure' })
  })

  it('passes for signed contributors, the maintainer, bots and allowlisted unlinked authors', async () => {
    const claude: Commit = { author: null, commit: { author: { name: 'Claude', email: 'noreply@anthropic.com' } } }
    const { github, state } = fakeGitHub({
      prAuthor: alice,
      commits: [commitBy('alice', 101), commitBy('abdul712', 1), commitBy('dependabot[bot]', 2), commitBy('claude', 3), claude],
      signed: [{ name: 'alice', id: 101 }],
    })
    await run({ github, context: prOpened, core })
    expect(state.statuses.at(-1)).toMatchObject({ state: 'success' })
    expect(state.comments).toHaveLength(0)
  })

  it('asks authors without a linked GitHub account to link their email', async () => {
    const stranger: Commit = { author: null, commit: { author: { name: 'Someone', email: 'someone@example.com' } } }
    const { github, state } = fakeGitHub({ prAuthor: { login: 'abdul712', id: 1 }, commits: [stranger] })
    await run({ github, context: prOpened, core })
    expect(state.statuses.at(-1)).toMatchObject({ state: 'failure' })
    expect(state.comments[0].body).toContain('Someone')
  })

  it('works before the signatures file exists', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)], noFile: true })
    await run({ github, context: comment(run.SIGN_PHRASE, alice), core })
    expect(state.file!.list).toHaveLength(1)
    expect(state.statuses.at(-1)).toMatchObject({ state: 'success' })
  })

  it('does nothing for ordinary comments, issues and closed PRs', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [] })
    await run({ github, context: comment('Looks good!', alice), core })
    await run({ github, context: { ...comment(run.SIGN_PHRASE, alice), payload: { ...comment(run.SIGN_PHRASE, alice).payload, issue: { number: 3 } } }, core })
    await run({ github, context: { ...prOpened, payload: { action: 'closed', pull_request: { number: 7 } } }, core })
    expect(state.statuses).toHaveLength(0)
    expect(state.comments).toHaveLength(0)
  })

  it('runs for a pull request in this repository through workflow_run', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)] })
    const context = { eventName: 'workflow_run', repo, payload: { workflow_run: { event: 'pull_request', pull_requests: [{ number: 7 }], head_branch: 'feature', head_sha: 'headsha', head_repository: { owner: { login: 'abdul712' } } } } }
    await run({ github, context, core })
    expect(state.statuses.at(-1)).toMatchObject({ context: 'CLA', state: 'failure' })
    expect(state.listedHeads).toEqual([])
  })

  it('finds a fork pull request by its head branch when workflow_run has no pull_requests', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)], signed: [{ name: 'alice', id: 101 }] })
    const context = { eventName: 'workflow_run', repo, payload: { workflow_run: { event: 'pull_request', pull_requests: [], head_branch: 'fix-typo', head_sha: 'forksha', head_repository: { owner: { login: 'alice' } } } } }
    await run({ github, context, core })
    expect(state.listedHeads).toEqual(['alice:fix-typo'])
    expect(state.statuses.at(-1)).toMatchObject({ state: 'success' })
  })

  it('ignores workflow_run events that did not come from a pull request', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [] })
    const context = { eventName: 'workflow_run', repo, payload: { workflow_run: { event: 'push', pull_requests: [] } } }
    await run({ github, context, core })
    expect(state.statuses).toHaveLength(0)
  })

  it('recreates the cla-signatures branch from main if it was deleted, then records the signature', async () => {
    const { github, state } = fakeGitHub({ prAuthor: alice, commits: [commitBy('alice', 101)], noBranch: true })
    await run({ github, context: comment(run.SIGN_PHRASE, alice), core })
    expect(state.createdRefs).toEqual([{ owner: 'abdul712', repo: 'tracewise', ref: 'refs/heads/cla-signatures', sha: 'mainsha' }])
    expect(state.file!.list).toEqual([expect.objectContaining({ name: 'alice', id: 101 })])
    expect(state.statuses.at(-1)).toMatchObject({ state: 'success' })
  })
})
