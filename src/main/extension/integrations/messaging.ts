import nodemailer from 'nodemailer'
import { connection, IntegrationError, isConnected } from '@main/integrations/base'
import { getSettings } from '@main/settings'
import { esc, safeHref } from '@shared/report'
import { redactDeep } from '@shared/redact'

/** Slack mrkdwn: escape the three control characters so recorded text cannot add mentions or links. */
const slack = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const webUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined)

export interface Notice {
  title: string
  text: string
  url?: string
  facts?: [string, string][]
  tone?: 'good' | 'bad' | 'neutral'
}

async function post(url: string, body: unknown, name: string) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new IntegrationError(`${name}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
}

export async function sendSlack(n: Notice) {
  const { secret } = connection('slack')
  const emoji = n.tone === 'good' ? ':white_check_mark:' : n.tone === 'bad' ? ':red_circle:' : ':information_source:'
  await post(
    secret,
    {
      text: slack(`${n.title}: ${n.text}`),
      blocks: [
        { type: 'section', text: { type: 'mrkdwn', text: `${emoji} *${slack(n.title)}*\n${slack(n.text)}` } },
        ...(n.facts?.length ? [{ type: 'section', fields: n.facts.slice(0, 10).map(([k, v]) => ({ type: 'mrkdwn', text: `*${slack(k)}*\n${slack(v)}` })) }] : []),
        ...(webUrl(n.url) ? [{ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open' }, url: webUrl(n.url) }] }] : []),
        { type: 'context', elements: [{ type: 'mrkdwn', text: 'Sent by Tracewise' }] },
      ],
    },
    'Slack',
  )
}

export async function sendTeams(n: Notice) {
  const { secret } = connection('teams')
  await post(
    secret,
    {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [
              { type: 'TextBlock', text: n.title, weight: 'Bolder', size: 'Medium', color: n.tone === 'bad' ? 'Attention' : n.tone === 'good' ? 'Good' : 'Default' },
              { type: 'TextBlock', text: n.text, wrap: true },
              ...(n.facts?.length ? [{ type: 'FactSet', facts: n.facts.map(([title, value]) => ({ title, value })) }] : []),
            ],
            actions: webUrl(n.url) ? [{ type: 'Action.OpenUrl', title: 'Open', url: webUrl(n.url) }] : [],
          },
        },
      ],
    },
    'Teams',
  )
}

export async function sendEmail(opts: { to?: string; subject: string; html: string; text?: string; attachments?: { filename: string; content: Buffer; contentType?: string }[] }) {
  const { values, secret } = connection('email')
  const port = Number(values.port || 587)
  const transport = nodemailer.createTransport({ host: values.host, port, secure: port === 465, auth: values.user ? { user: values.user, pass: secret } : undefined })
  const to = opts.to || values.to
  if (!to) throw new IntegrationError('Add recipients, or set default recipients in Settings → Integrations → Email.')
  await transport.sendMail({ from: values.from, to, subject: opts.subject, html: opts.html, text: opts.text, attachments: opts.attachments })
}

export async function testMessaging(kind: 'slack' | 'teams' | 'email') {
  const n: Notice = { title: 'Tracewise is connected', text: 'You will get session summaries, filed defects and run results here.', tone: 'good' }
  if (kind === 'slack') await sendSlack(n)
  else if (kind === 'teams') await sendTeams(n)
  else await sendEmail({ subject: n.title, html: `<p>${n.text}</p>` })
}

/** Fan a notice out to every connected channel subscribed to the event. */
export async function broadcastNotice(channels: ('slack' | 'teams' | 'email')[], notice: Notice): Promise<string[]> {
  // Notices leave the machine: redact them like every export.
  const n = redactDeep(notice, { rules: getSettings().masking })
  const errors: string[] = []
  for (const ch of channels) {
    if (!isConnected(ch)) continue
    try {
      if (ch === 'slack') await sendSlack(n)
      else if (ch === 'teams') await sendTeams(n)
      else {
        const facts = (n.facts ?? []).map(([k, v]) => `<tr><td style="color:#666;padding-right:12px">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')
        await sendEmail({ subject: n.title, html: `<p>${esc(n.text)}</p>${facts ? `<table>${facts}</table>` : ''}${webUrl(n.url) ? `<p><a href="${safeHref(n.url)}">Open</a></p>` : ''}` })
      }
    } catch (err) {
      errors.push(`${ch}: ${(err as Error).message}`)
    }
  }
  return errors
}
