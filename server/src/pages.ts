const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** Link targets from synced data: only web links, never javascript: or data:. */
const safeHref = (v: unknown) => (/^https?:\/\//i.test(String(v ?? '').trim()) ? esc(String(v).trim()) : '#')

const STYLE = `
:root{--bg:#fff;--fg:#14141a;--muted:#6b6b7b;--line:#e7e7ee;--card:#fafafc;--pass:#16a34a;--fail:#dc2626;--warn:#d97706;--accent:#6d5efc}
@media (prefers-color-scheme:dark){:root{--bg:#0e0e12;--fg:#ededf2;--muted:#9a9aab;--line:#26262f;--card:#15151b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:980px;margin:0 auto;padding:40px 16px}h1{font-size:24px;margin:0 0 4px;letter-spacing:-.02em}h2{font-size:16px;margin:32px 0 10px}
.muted{color:var(--muted)}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
input,textarea{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:9px 11px}
button{font:inherit;background:var(--accent);color:#fff;border:0;border-radius:8px;padding:9px 16px;font-weight:600;cursor:pointer}
label{display:block;font-size:12px;color:var(--muted);margin:14px 0 6px}
.step{display:grid;grid-template-columns:32px 1fr 260px;gap:14px;border:1px solid var(--line);border-left:4px solid var(--pass);border-radius:10px;padding:12px;margin-bottom:10px;background:var(--card)}
.step.failed{border-left-color:var(--fail)}.step.warning{border-left-color:var(--warn)}.step.info{border-left-color:var(--muted)}
.step img{width:260px;border-radius:6px;border:1px solid var(--line)}
.c{font-size:12.5px;border-top:1px solid var(--line);margin-top:8px;padding-top:6px}.c b{font-weight:600}
form.inline{display:flex;gap:6px;margin-top:8px}form.inline input{padding:6px 9px}form.inline button{padding:6px 12px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:7px;border-bottom:1px solid var(--line)}
a{color:var(--accent)}
@media(max-width:700px){.step{grid-template-columns:24px 1fr}.step img{grid-column:1/-1;width:100%}}
`

function page(title: string, body: string, script = '', nonce = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(title)}</title><style>${STYLE}</style></head><body><main>${body}</main>${script ? `<script nonce="${esc(nonce)}">${script}</script>` : ''}</body></html>`
}

interface ShareData {
  session: { title: string; startedAt: number; environment?: string; build?: string; startUrl: string; summary?: string; tester?: string }
  steps: { id: string; index: number; description: string; status: string; flags: string[]; screenshotId?: string; url: string }[]
  defects: { title: string; severity: string; trackerKey?: string; trackerUrl?: string }[]
  cases: { id: string; title: string; steps: { action: string; expected: string }[] }[]
}

/** Read-only session view for the team debrief; signed-in members (or anyone for public shares) can comment on steps. */
export function shareView(id: string, d: ShareData, comments: { stepId: string; author: string; text: string; created_at: number }[], canComment: boolean, nonce = '') {
  const byStep = new Map<string, typeof comments>()
  for (const c of comments) byStep.set(c.stepId, [...(byStep.get(c.stepId) ?? []), c])
  const steps = d.steps
    .map(
      (s) => `<article class="step ${esc(s.status)}" id="step-${esc(s.id)}">
  <div class="muted">${s.index + 1}</div>
  <div><b>${esc(s.description)}</b><div class="muted" style="font-size:12px;word-break:break-all">${esc(s.url)}</div>
  ${s.flags.length ? `<div style="color:var(--fail);font-size:12px">${s.flags.map(esc).join(' · ')}</div>` : ''}
  ${(byStep.get(s.id) ?? []).map((c) => `<div class="c"><b>${esc(c.author)}</b> <span class="muted">${new Date(c.created_at).toLocaleString()}</span><br/>${esc(c.text)}</div>`).join('')}
  ${canComment ? `<form class="inline" data-step="${esc(s.id)}"><input name="author" placeholder="Your name" style="max-width:140px" required/><input name="text" placeholder="Comment on this step" required/><button>Post</button></form>` : ''}
  </div>
  ${s.screenshotId ? `<img loading="lazy" src="/api/shares/${esc(id)}/images/${esc(s.screenshotId)}" alt="Step ${s.index + 1}"/>` : '<div></div>'}
</article>`,
    )
    .join('')
  const failed = d.steps.filter((s) => s.status === 'failed').length
  const body = `
<div class="muted">Shared Tracewise session</div>
<h1>${esc(d.session.title)}</h1>
<div class="muted">${new Date(d.session.startedAt).toLocaleString()} · ${d.steps.length} steps · ${failed} failed${d.session.environment ? ` · ${esc(d.session.environment)}` : ''}${d.session.build ? ` · build ${esc(d.session.build)}` : ''}${d.session.tester ? ` · ${esc(d.session.tester)}` : ''}</div>
${d.session.summary ? `<h2>Summary</h2><p>${esc(d.session.summary)}</p>` : ''}
${d.defects.length ? `<h2>Defects</h2><table>${d.defects.map((x) => `<tr><td>${esc(x.title)}</td><td>${esc(x.severity)}</td><td>${x.trackerUrl ? `<a href="${safeHref(x.trackerUrl)}" rel="noopener noreferrer">${esc(x.trackerKey)}</a>` : 'Draft'}</td></tr>`).join('')}</table>` : ''}
<h2>Steps</h2>${steps}
${d.cases.length ? `<h2>Test cases</h2>${d.cases.map((c) => `<div class="card" style="margin-bottom:10px"><b>${esc(c.id)} ${esc(c.title)}</b><ol>${c.steps.map((s) => `<li>${esc(s.action)} <span class="muted">→ ${esc(s.expected)}</span></li>`).join('')}</ol></div>`).join('')}` : ''}
<p class="muted" style="margin-top:40px;font-size:12px">Sensitive values were redacted before sharing.</p>`
  const script = canComment
    ? `document.querySelectorAll('form[data-step]').forEach(f=>f.addEventListener('submit',async e=>{e.preventDefault();const d=new FormData(f);const r=await fetch('/api/shares/${esc(id)}/comments/public',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({stepId:f.dataset.step,author:d.get('author'),text:d.get('text')})});if(r.ok)location.reload();else alert('Could not post the comment.')}))`
    : ''
  return page(d.session.title, body, script, nonce)
}

/** Guest reporting portal: no install, no account. */
export function guestForm(slug: string, workspace: string, submitted = false, nonce = '') {
  const body = submitted
    ? `<h1>Thank you</h1><p class="muted">Your report reached the ${esc(workspace)} QA team.</p><p><a href="/guest/${esc(slug)}">Report another issue</a></p>`
    : `<div class="muted">${esc(workspace)}</div><h1>Report an issue</h1><p class="muted">Tell the QA team what went wrong. A screenshot helps a lot.</p>
<form method="post" action="/api/guest/${esc(slug)}" enctype="multipart/form-data" class="card">
<label for="title">What went wrong?</label><input id="title" name="title" required maxlength="200" placeholder="The Pay button does nothing"/>
<label for="description">Details</label><textarea id="description" name="description" rows="6" required placeholder="What did you do, what did you expect, and what happened instead?"></textarea>
<label for="url">Page address (optional)</label><input id="url" name="url" type="url" placeholder="https://"/>
<label for="email">Your email (optional, for follow-up)</label><input id="email" name="email" type="email"/>
<label for="screenshot">Screenshot (optional, PNG or JPEG up to 5 MB)</label><input id="screenshot" name="screenshot" type="file" accept="image/png,image/jpeg"/>
<input type="hidden" name="browser" id="browser"/>
<div style="margin-top:18px"><button>Send report</button></div></form>`
  return page(`Report an issue · ${workspace}`, body, `const b=document.getElementById('browser');if(b)b.value=navigator.userAgent`, nonce)
}

/** License dashboard: active users, versions and churn. Needs the admin token. */
export function adminPage(nonce = '') {
  const body = `<h1>Tracewise licensing</h1><p class="muted">Active machines, versions and churn. Paste the ADMIN_TOKEN to load.</p>
<div class="card"><input id="t" type="password" placeholder="Admin token"/><div style="margin-top:10px"><button id="go">Load</button></div></div><div id="out"></div>`
  const script = `document.getElementById('go').onclick=async()=>{const t=document.getElementById('t').value;const r=await fetch('/api/license/stats',{headers:{authorization:'Bearer '+t}});const o=document.getElementById('out');if(!r.ok){o.innerHTML='<p>Wrong token.</p>';return}const d=await r.json();const e=v=>String(v??'').replace(/[&<>"']/g,ch=>'&#'+ch.charCodeAt(0)+';');const tbl=(rows,cols)=>'<table><tr>'+cols.map(c=>'<th>'+e(c)+'</th>').join('')+'</tr>'+rows.map(r=>'<tr>'+cols.map(c=>'<td>'+e(r[c])+'</td>').join('')+'</tr>').join('')+'</table>';o.innerHTML='<h2>Active machines (30 days): '+e(d.activeMachines30d)+'</h2><h2>Churn (30 days): '+e(d.churned30d)+'</h2><h2>Licenses</h2>'+tbl(d.licenses,['edition','status','count'])+'<h2>Versions</h2>'+tbl(d.versions,['version','count'])+'<h2>Operating systems</h2>'+tbl(d.os,['os','count'])+'<h2>Recent</h2>'+tbl(d.recent.map(x=>({...x,exp:x.exp?new Date(x.exp).toISOString().slice(0,10):'perpetual',created_at:new Date(x.created_at).toISOString().slice(0,10)})),['email','edition','seats','status','source','exp','created_at'])}`
  return page('Tracewise licensing', body, script, nonce)
}
