import { esc } from '@shared/report'
import type { DocsKind } from '@shared/types'
import { basic, connection, http, IntegrationError, readError, trimSlash } from '@main/integrations/base'

export interface PublishInput {
  title: string
  /** Blocks of content, rendered per platform. */
  sections: { heading: string; paragraphs?: string[]; list?: string[]; table?: { head: string[]; rows: string[][] } }[]
  images: { filename: string; data: Buffer; caption: string }[]
  pdf?: Buffer
}

async function confluence(input: PublishInput): Promise<string> {
  const { values, secret } = connection('confluence')
  const base = trimSlash(values.baseUrl)
  const auth = basic(values.email, secret)
  const storage = [
    ...input.sections.map(
      (s) =>
        `<h2>${esc(s.heading)}</h2>${(s.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`).join('')}${s.list?.length ? `<ol>${s.list.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>` : ''}${
          s.table ? `<table><tbody><tr>${s.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''
        }`,
    ),
    input.images.length ? `<h2>Screenshots</h2>${input.images.map((i) => `<p><strong>${esc(i.caption)}</strong></p><ac:image ac:width="720"><ri:attachment ri:filename="${esc(i.filename)}" /></ac:image>`).join('')}` : '',
  ].join('')
  const page = await http<{ id: string; _links: { base?: string; webui: string } }>('Confluence', `${base}/rest/api/content`, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'page',
      title: input.title,
      space: { key: values.spaceKey },
      ...(values.parentId ? { ancestors: [{ id: values.parentId }] } : {}),
      body: { storage: { value: storage, representation: 'storage' } },
    }),
  })
  for (const img of input.images) {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(img.data)], { type: 'image/jpeg' }), img.filename)
    const res = await fetch(`${base}/rest/api/content/${page.id}/child/attachment`, { method: 'POST', headers: { authorization: auth, 'X-Atlassian-Token': 'no-check' }, body: form })
    if (!res.ok) throw new IntegrationError(await readError(res, 'Confluence'))
  }
  return `${page._links.base ?? base}${page._links.webui}`
}

const NOTION = 'https://api.notion.com/v1'

async function notion(input: PublishInput): Promise<string> {
  const { values, secret } = connection('notion')
  const headers = { authorization: `Bearer ${secret}`, 'Notion-Version': '2022-06-28', 'content-type': 'application/json' }
  const rich = (t: string) => [{ type: 'text', text: { content: t.slice(0, 1900) } }]
  const children: unknown[] = []
  for (const s of input.sections) {
    children.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: rich(s.heading) } })
    for (const p of s.paragraphs ?? []) children.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: rich(p) } })
    for (const l of s.list ?? []) children.push({ object: 'block', type: 'numbered_list_item', numbered_list_item: { rich_text: rich(l) } })
    if (s.table) {
      children.push({
        object: 'block',
        type: 'table',
        table: {
          table_width: s.table.head.length,
          has_column_header: true,
          children: [s.table.head, ...s.table.rows].slice(0, 99).map((r) => ({ type: 'table_row', table_row: { cells: r.map((c) => rich(c)) } })),
        },
      })
    }
  }
  for (const img of input.images.slice(0, 20)) {
    // Notion File Upload API: create, send the bytes, then reference the upload in an image block.
    const up = await http<{ id: string; upload_url: string }>('Notion', `${NOTION}/file_uploads`, { method: 'POST', headers, body: JSON.stringify({ filename: img.filename, content_type: 'image/jpeg' }) })
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(img.data)], { type: 'image/jpeg' }), img.filename)
    const res = await fetch(up.upload_url, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'Notion-Version': '2022-06-28' }, body: form })
    if (!res.ok) throw new IntegrationError(await readError(res, 'Notion upload'))
    children.push({ object: 'block', type: 'image', image: { type: 'file_upload', file_upload: { id: up.id }, caption: rich(img.caption) } })
  }
  const page = await http<{ url: string; id: string }>('Notion', `${NOTION}/pages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ parent: { page_id: values.parentPageId }, properties: { title: { title: rich(input.title) } }, children: children.slice(0, 100) }),
  })
  // Notion accepts at most 100 children per request.
  for (let i = 100; i < children.length; i += 100) {
    await http('Notion', `${NOTION}/blocks/${page.id}/children`, { method: 'PATCH', headers, body: JSON.stringify({ children: children.slice(i, i + 100) }) })
  }
  return page.url
}

async function sharepoint(input: PublishInput): Promise<string> {
  const { values, secret } = connection('sharepoint')
  if (!input.pdf) throw new IntegrationError('SharePoint publishing uploads the PDF report.')
  const folder = (values.folder || 'Tracewise').replace(/^\/|\/$/g, '')
  const name = `${input.title.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`
  const r = await http<{ webUrl: string }>('SharePoint', `https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(values.siteId)}/drive/root:/${encodeURI(`${folder}/${name}`)}:/content`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/pdf' },
    body: new Uint8Array(input.pdf),
  })
  return r.webUrl
}

export async function publishDoc(kind: DocsKind, input: PublishInput): Promise<string> {
  if (kind === 'confluence') return confluence(input)
  if (kind === 'notion') return notion(input)
  return sharepoint(input)
}
