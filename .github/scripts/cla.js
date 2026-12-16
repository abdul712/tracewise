// CLA check for pull requests. Run by .github/workflows/cla.yml through actions/github-script.
//
// Contributors sign by commenting SIGN_PHRASE on their pull request. Signatures are stored in
// signatures/cla.json on the cla-signatures branch, so the bot never pushes to the protected main.
// Pull request events reach this script through workflow_run (after the read-only "CLA trigger"
// workflow), because GitHub blocks pull_request_target on public repositories by default. The run
// has a write token, so this file must never check out, require or execute anything from the pull
// request. It only reads metadata through the API.

const SIGN_PHRASE = 'I have read the CLA Document and I hereby sign the CLA'
const RECHECK = 'recheck'
const BRANCH = 'cla-signatures'
const FILE = 'signatures/cla.json'
const STATUS_CONTEXT = 'CLA'
const MARKER = '<!-- tracewise-cla -->'
/** Logins that never need to sign: the maintainer, the maintainer's coding agent and bots. */
const ALLOWLIST = ['abdul712', 'claude']
/** Commit author names (without a linked GitHub account) that never need to sign. */
const ALLOWED_NAMES = ['Claude']

const isBot = (login) => /\[bot\]$/i.test(login || '')
const allowed = (login) => ALLOWLIST.some((a) => a.toLowerCase() === String(login).toLowerCase()) || isBot(login)

/** Who has to sign: the PR author and every commit author, by GitHub account where linked. */
function requiredSigners(pr, commits) {
  const logins = new Map()
  const unlinked = new Set()
  const add = (user) => {
    if (user?.login && !allowed(user.login)) logins.set(user.login.toLowerCase(), { login: user.login, id: user.id })
  }
  add(pr.user)
  for (const c of commits) {
    if (c.author?.login) add(c.author)
    else {
      const name = c.commit?.author?.name || c.commit?.author?.email || 'unknown'
      if (!ALLOWED_NAMES.includes(name)) unlinked.add(name)
    }
  }
  return { signers: [...logins.values()], unlinked: [...unlinked] }
}

async function readSignatures(github, repo) {
  try {
    const { data } = await github.rest.repos.getContent({ ...repo, path: FILE, ref: BRANCH })
    const json = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'))
    return { list: Array.isArray(json.signedContributors) ? json.signedContributors : [], sha: data.sha }
  } catch (e) {
    if (e.status === 404) return { list: [], sha: undefined }
    throw e
  }
}

/** Recreate the signatures branch from the default branch if someone deleted it. */
async function ensureBranch(github, repo) {
  try {
    await github.rest.git.getRef({ ...repo, ref: `heads/${BRANCH}` })
    return false
  } catch (e) {
    if (e.status !== 404) throw e
  }
  const { data: info } = await github.rest.repos.get(repo)
  const { data: head } = await github.rest.git.getRef({ ...repo, ref: `heads/${info.default_branch}` })
  await github.rest.git.createRef({ ...repo, ref: `refs/heads/${BRANCH}`, sha: head.object.sha })
  return true
}

async function writeSignatures(github, repo, list, sha, message) {
  const content = Buffer.from(JSON.stringify({ signedContributors: list }, null, 2) + '\n').toString('base64')
  if (await ensureBranch(github, repo)) {
    // The new branch starts from the default branch, which may already hold an older signatures file.
    sha = (await readSignatures(github, repo)).sha
  }
  await github.rest.repos.createOrUpdateFileContents({ ...repo, path: FILE, branch: BRANCH, message, content, sha })
}

function report(missing, unlinked, repo) {
  const doc = `https://github.com/${repo.owner}/${repo.repo}/blob/main/CLA.md`
  const lines = [MARKER, `Thank you for your pull request. Before we can merge it, please sign our [Contributor License Agreement](${doc}).`, '']
  if (missing.length) {
    lines.push(`To sign, post a comment on this pull request with exactly this sentence:`, '', '```', SIGN_PHRASE, '```', '')
    lines.push(`Still to sign: ${missing.map((s) => '@' + s.login).join(', ')}`)
  }
  if (unlinked.length) {
    lines.push('', `Some commits are by authors without a linked GitHub account (${unlinked.join(', ')}). Add the commit email to your GitHub account, or amend the commits with an email that is linked, then comment \`${RECHECK}\`.`)
  }
  lines.push('', `You only sign once. After signing, comment \`${RECHECK}\` to run the check again.`)
  return lines.join('\n')
}

async function upsertComment(github, repo, number, body) {
  const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: number, per_page: 100 })
  const mine = comments.find((c) => isBot(c.user?.login) && (c.body || '').includes(MARKER))
  if (mine) await github.rest.issues.updateComment({ ...repo, comment_id: mine.id, body })
  else await github.rest.issues.createComment({ ...repo, issue_number: number, body })
}

/**
 * The pull request behind a "CLA trigger" run. GitHub fills workflow_run.pull_requests only for
 * branches in this repository; for forks, find the open PR by its head branch and commit.
 */
async function pullRequestForRun(github, repo, wr) {
  if (!wr || wr.event !== 'pull_request') return undefined
  if (wr.pull_requests?.length) return wr.pull_requests[0].number
  const owner = wr.head_repository?.owner?.login
  if (!owner || !wr.head_branch) return undefined
  const { data } = await github.rest.pulls.list({ ...repo, state: 'open', head: `${owner}:${wr.head_branch}`, per_page: 10 })
  return (data.find((p) => p.head.sha === wr.head_sha) ?? data[0])?.number
}

module.exports = async function run({ github, context, core }) {
  const repo = context.repo
  const event = context.eventName
  let number

  if (event === 'issue_comment') {
    if (!context.payload.issue?.pull_request) return
    const body = (context.payload.comment?.body || '').trim()
    if (body !== SIGN_PHRASE && body.toLowerCase() !== RECHECK) return
    number = context.payload.issue.number
  } else if (event === 'workflow_run') {
    number = await pullRequestForRun(github, repo, context.payload.workflow_run)
    if (!number) return core.info('CLA: no open pull request for this run')
  } else if (event === 'pull_request_target') {
    if (context.payload.action === 'closed') return
    number = context.payload.pull_request.number
  } else return

  const { data: pr } = await github.rest.pulls.get({ ...repo, pull_number: number })
  const commits = await github.paginate(github.rest.pulls.listCommits, { ...repo, pull_number: number, per_page: 100 })
  const { signers, unlinked } = requiredSigners(pr, commits)

  let { list, sha } = await readSignatures(github, repo)
  const signed = (s) => list.some((x) => x.id === s.id || String(x.name).toLowerCase() === s.login.toLowerCase())

  // Record a signature when someone who still has to sign posts the sentence.
  if (event === 'issue_comment' && context.payload.comment.body.trim() === SIGN_PHRASE) {
    const commenter = context.payload.comment.user
    const signer = signers.find((s) => s.id === commenter.id)
    if (signer && !signed(signer)) {
      const entry = { name: signer.login, id: signer.id, comment_id: context.payload.comment.id, created_at: context.payload.comment.created_at, repoId: context.payload.repository?.id, pullRequestNo: number }
      try {
        await writeSignatures(github, repo, [...list, entry], sha, `@${signer.login} signed the CLA in #${number}`)
      } catch (e) {
        if (e.status !== 409 && e.status !== 422) throw e
        // Someone else signed at the same moment: reload and try once more.
        ;({ list, sha } = await readSignatures(github, repo))
        if (!signed(signer)) await writeSignatures(github, repo, [...list, entry], sha, `@${signer.login} signed the CLA in #${number}`)
      }
      list = [...list.filter((x) => x.id !== entry.id), entry]
    }
  }

  const missing = signers.filter((s) => !signed(s))
  const ok = missing.length === 0 && unlinked.length === 0
  await github.rest.repos.createCommitStatus({
    ...repo,
    sha: pr.head.sha,
    context: STATUS_CONTEXT,
    state: ok ? 'success' : 'failure',
    description: ok ? 'All contributors have signed the CLA.' : `CLA not signed yet: ${[...missing.map((s) => s.login), ...unlinked].join(', ')}`.slice(0, 140),
  })
  if (!ok) await upsertComment(github, repo, number, report(missing, unlinked, repo))
  else if (signers.length) {
    const comments = await github.paginate(github.rest.issues.listComments, { ...repo, issue_number: number, per_page: 100 })
    const mine = comments.find((c) => isBot(c.user?.login) && (c.body || '').includes(MARKER))
    if (mine) await github.rest.issues.updateComment({ ...repo, comment_id: mine.id, body: `${MARKER}\nAll contributors have signed the CLA. Thank you!` })
  }
  core.info(ok ? 'CLA: all signed' : `CLA: missing ${missing.map((s) => s.login).join(', ')} ${unlinked.join(', ')}`)
}

module.exports.SIGN_PHRASE = SIGN_PHRASE
module.exports.requiredSigners = requiredSigners
