import type { IntegrationId, RealtimeVoiceProvider, VoiceKind } from './types'

export type IntegrationCategory = 'tracker' | 'testmgmt' | 'repo' | 'ci' | 'messaging' | 'docs' | 'observability' | 'voice'

export interface IntegrationField {
  key: string
  label: string
  placeholder?: string
  help?: string
  type?: 'text' | 'url' | 'email' | 'select' | 'number'
  options?: { value: string; label: string }[]
  required?: boolean
}

export interface IntegrationDef {
  id: IntegrationId
  name: string
  categories: IntegrationCategory[]
  blurb: string
  fields: IntegrationField[]
  /** Label of the keychain-stored secret, or null when none is needed. */
  secret: { label: string; help?: string } | null
  docs?: string
  /** Which edition unlocks it (Community covers the basics, per the spec). */
  edition: 'community' | 'pro' | 'team'
}

export const CATEGORY_LABEL: Record<IntegrationCategory, string> = {
  tracker: 'Defect trackers',
  testmgmt: 'Test management',
  repo: 'Source control',
  ci: 'CI',
  messaging: 'Messaging',
  docs: 'Docs and knowledge',
  observability: 'Observability',
  voice: 'Realtime voice',
}

const url = (key: string, label: string, placeholder: string, help?: string): IntegrationField => ({ key, label, placeholder, help, type: 'url', required: true })
const text = (key: string, label: string, placeholder?: string, help?: string, required = true): IntegrationField => ({ key, label, placeholder, help, type: 'text', required })

export const INTEGRATIONS: IntegrationDef[] = [
  // ---------- Defect trackers ----------
  {
    id: 'jira',
    name: 'Jira',
    categories: ['tracker'],
    blurb: 'Cloud or Data Center, through the REST API. No marketplace app needed.',
    fields: [
      {
        key: 'deployment',
        label: 'Deployment',
        type: 'select',
        options: [
          { value: 'cloud', label: 'Jira Cloud' },
          { value: 'datacenter', label: 'Data Center / Server' },
        ],
        required: true,
      },
      url('baseUrl', 'Site URL', 'https://your-team.atlassian.net'),
      { key: 'email', label: 'Account email (Cloud)', type: 'email', placeholder: 'you@company.com' },
    ],
    secret: { label: 'API token or personal access token', help: 'https://id.atlassian.com/manage-profile/security/api-tokens' },
    edition: 'community',
  },
  {
    id: 'azuredevops',
    name: 'Azure DevOps',
    categories: ['tracker', 'repo'],
    blurb: 'Bugs as work items, and pull requests to Azure Repos.',
    fields: [url('baseUrl', 'Organization URL', 'https://dev.azure.com/acme'), text('project', 'Default project', 'Shop')],
    secret: { label: 'Personal access token', help: 'https://learn.microsoft.com/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate' },
    edition: 'pro',
  },
  {
    id: 'github',
    name: 'GitHub',
    categories: ['tracker', 'repo'],
    blurb: 'Issues, and pull requests with generated tests.',
    fields: [{ key: 'baseUrl', label: 'API URL (GitHub Enterprise only)', placeholder: 'https://api.github.com', type: 'url' }],
    secret: { label: 'Personal access token', help: 'https://github.com/settings/personal-access-tokens' },
    edition: 'community',
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    categories: ['tracker', 'repo'],
    blurb: 'Issues and merge requests on gitlab.com or self-managed.',
    fields: [{ key: 'baseUrl', label: 'GitLab URL', placeholder: 'https://gitlab.com', type: 'url' }],
    secret: { label: 'Personal access token (api scope)', help: 'https://gitlab.com/-/user_settings/personal_access_tokens' },
    edition: 'pro',
  },
  {
    id: 'linear',
    name: 'Linear',
    categories: ['tracker'],
    blurb: 'Issues with screenshots embedded.',
    fields: [],
    secret: { label: 'Personal API key', help: 'https://linear.app/settings/account/security' },
    edition: 'community',
  },
  {
    id: 'youtrack',
    name: 'YouTrack',
    categories: ['tracker'],
    blurb: 'Issues with attachments in YouTrack Cloud or Server.',
    fields: [url('baseUrl', 'YouTrack URL', 'https://acme.youtrack.cloud')],
    secret: { label: 'Permanent token' },
    edition: 'pro',
  },
  {
    id: 'clickup',
    name: 'ClickUp',
    categories: ['tracker'],
    blurb: 'Tasks in a ClickUp list, with attachments.',
    fields: [],
    secret: { label: 'Personal API token', help: 'https://app.clickup.com/settings/apps' },
    edition: 'pro',
  },
  {
    id: 'asana',
    name: 'Asana',
    categories: ['tracker'],
    blurb: 'Tasks in an Asana project, with attachments.',
    fields: [],
    secret: { label: 'Personal access token', help: 'https://app.asana.com/0/my-apps' },
    edition: 'pro',
  },
  // ---------- Test management ----------
  {
    id: 'xray',
    name: 'Xray (Cloud)',
    categories: ['testmgmt'],
    blurb: 'Import test cases and executions into Xray for Jira Cloud.',
    fields: [text('clientId', 'Client ID'), { key: 'region', label: 'Region', type: 'select', options: [{ value: 'global', label: 'Global' }, { value: 'eu', label: 'EU' }, { value: 'us', label: 'US' }, { value: 'au', label: 'Australia' }] }],
    secret: { label: 'Client secret', help: 'https://docs.getxray.app/display/XRAYCLOUD/Global+Settings%3A+API+Keys' },
    edition: 'pro',
  },
  {
    id: 'zephyr',
    name: 'Zephyr Scale',
    categories: ['testmgmt'],
    blurb: 'Create test cases, cycles and executions in Zephyr Scale Cloud.',
    fields: [{ key: 'baseUrl', label: 'API URL', placeholder: 'https://api.zephyrscale.smartbear.com/v2', type: 'url' }],
    secret: { label: 'API access token' },
    edition: 'pro',
  },
  {
    id: 'testrail',
    name: 'TestRail',
    categories: ['testmgmt'],
    blurb: 'Add cases, runs and results to a TestRail project.',
    fields: [url('baseUrl', 'TestRail URL', 'https://acme.testrail.io'), { key: 'user', label: 'User email', type: 'email', required: true }],
    secret: { label: 'API key' },
    edition: 'pro',
  },
  {
    id: 'qtest',
    name: 'qTest',
    categories: ['testmgmt'],
    blurb: 'Test cases, runs and logs in Tricentis qTest Manager.',
    fields: [url('baseUrl', 'qTest URL', 'https://acme.qtestnet.com')],
    secret: { label: 'API bearer token' },
    edition: 'pro',
  },
  {
    id: 'testmo',
    name: 'Testmo',
    categories: ['testmgmt'],
    blurb: 'Submit automation runs with results to Testmo.',
    fields: [url('baseUrl', 'Testmo URL', 'https://acme.testmo.net')],
    secret: { label: 'API token' },
    edition: 'pro',
  },
  {
    id: 'qase',
    name: 'Qase',
    categories: ['testmgmt'],
    blurb: 'Create cases, runs and results in Qase.',
    fields: [],
    secret: { label: 'API token', help: 'https://app.qase.io/user/api/token' },
    edition: 'pro',
  },
  // ---------- Source control & CI ----------
  {
    id: 'bitbucket',
    name: 'Bitbucket',
    categories: ['repo'],
    blurb: 'Pull requests to Bitbucket Cloud repositories.',
    fields: [text('username', 'Username or email')],
    secret: { label: 'App password or API token', help: 'https://bitbucket.org/account/settings/app-passwords/' },
    edition: 'pro',
  },
  {
    id: 'jenkins',
    name: 'Jenkins',
    categories: ['ci'],
    blurb: 'Trigger a Jenkins job after a pull request, and generate a Jenkinsfile.',
    fields: [url('baseUrl', 'Jenkins URL', 'https://ci.acme.com'), text('user', 'User'), text('job', 'Job path', 'qa/playwright', undefined, false)],
    secret: { label: 'API token' },
    edition: 'pro',
  },
  { id: 'githubactions', name: 'GitHub Actions', categories: ['ci'], blurb: 'Generated workflow runs exported tests on every push.', fields: [], secret: null, edition: 'community' },
  { id: 'gitlabci', name: 'GitLab CI', categories: ['ci'], blurb: 'Generated .gitlab-ci.yml for exported tests.', fields: [], secret: null, edition: 'community' },
  { id: 'bitbucketpipelines', name: 'Bitbucket Pipelines', categories: ['ci'], blurb: 'Generated bitbucket-pipelines.yml for exported tests.', fields: [], secret: null, edition: 'community' },
  // ---------- Messaging ----------
  { id: 'slack', name: 'Slack', categories: ['messaging'], blurb: 'Post session summaries, filed defects and run results to a channel.', fields: [], secret: { label: 'Incoming webhook URL', help: 'https://api.slack.com/messaging/webhooks' }, edition: 'team' },
  { id: 'teams', name: 'Microsoft Teams', categories: ['messaging'], blurb: 'Post to a Teams channel through a workflow webhook.', fields: [], secret: { label: 'Workflow webhook URL', help: 'https://support.microsoft.com/office/create-incoming-webhooks-with-workflows-for-microsoft-teams-8ae491c7-0394-4861-ba59-055e33f75498' }, edition: 'team' },
  {
    id: 'email',
    name: 'Email (SMTP)',
    categories: ['messaging'],
    blurb: 'Email reports and notifications through your SMTP server.',
    fields: [
      text('host', 'SMTP host', 'smtp.acme.com'),
      { key: 'port', label: 'Port', type: 'number', placeholder: '587', required: true },
      text('user', 'Username', undefined, undefined, false),
      { key: 'from', label: 'From address', type: 'email', placeholder: 'qa@acme.com', required: true },
      { key: 'to', label: 'Default recipients', placeholder: 'team@acme.com', help: 'Comma-separated' },
    ],
    secret: { label: 'SMTP password' },
    edition: 'pro',
  },
  // ---------- Docs ----------
  {
    id: 'confluence',
    name: 'Confluence',
    categories: ['docs'],
    blurb: 'Publish execution reports as Confluence pages.',
    fields: [url('baseUrl', 'Confluence URL', 'https://acme.atlassian.net/wiki'), { key: 'email', label: 'Account email', type: 'email', required: true }, text('spaceKey', 'Space key', 'QA'), text('parentId', 'Parent page id', '123456', undefined, false)],
    secret: { label: 'API token' },
    edition: 'team',
  },
  {
    id: 'notion',
    name: 'Notion',
    categories: ['docs'],
    blurb: 'Publish reports as pages under a Notion page.',
    fields: [text('parentPageId', 'Parent page id', '1f2e3d…')],
    secret: { label: 'Internal integration secret', help: 'https://www.notion.so/profile/integrations' },
    edition: 'team',
  },
  {
    id: 'sharepoint',
    name: 'SharePoint',
    categories: ['docs'],
    blurb: 'Upload reports to a SharePoint document library through Microsoft Graph.',
    fields: [text('siteId', 'Site id', 'acme.sharepoint.com,…'), text('folder', 'Folder path', 'QA Reports')],
    secret: { label: 'Microsoft Graph access token', help: 'Use an app registration with Sites.ReadWrite.All' },
    edition: 'team',
  },
  // ---------- Observability ----------
  {
    id: 'sentry',
    name: 'Sentry',
    categories: ['observability'],
    blurb: 'Find backend errors near a failure by time and trace id.',
    fields: [{ key: 'baseUrl', label: 'Sentry URL', placeholder: 'https://sentry.io', type: 'url' }, text('org', 'Organization slug'), text('project', 'Project slug', undefined, undefined, false)],
    secret: { label: 'Auth token (event:read)' },
    edition: 'pro',
  },
  {
    id: 'datadog',
    name: 'Datadog',
    categories: ['observability'],
    blurb: 'Link defects to APM traces and logs around the failure.',
    fields: [{ key: 'site', label: 'Site', type: 'select', options: ['datadoghq.com', 'us3.datadoghq.com', 'us5.datadoghq.com', 'datadoghq.eu', 'ap1.datadoghq.com'].map((v) => ({ value: v, label: v })), required: true }, text('service', 'Service', 'web-api', undefined, false)],
    secret: null,
    edition: 'pro',
  },
  {
    id: 'newrelic',
    name: 'New Relic',
    categories: ['observability'],
    blurb: 'Link defects to distributed traces and errors in New Relic.',
    fields: [text('accountId', 'Account id'), { key: 'region', label: 'Region', type: 'select', options: [{ value: 'us', label: 'US' }, { value: 'eu', label: 'EU' }] }],
    secret: null,
    edition: 'pro',
  },
  // ---------- Realtime voice (speech-to-speech, the tester's own key) ----------
  { id: 'openairealtime', name: 'OpenAI Realtime', categories: ['voice'], blurb: 'Speech-to-speech for realtime voice in the recorder (Settings → Voice).', fields: [], secret: { label: 'OpenAI API key', help: 'https://platform.openai.com/api-keys' }, docs: 'https://platform.openai.com/docs/guides/realtime', edition: 'pro' },
  { id: 'geminilive', name: 'Gemini Live', categories: ['voice'], blurb: 'Google speech-to-speech for realtime voice in the recorder (Settings → Voice).', fields: [], secret: { label: 'Gemini API key', help: 'https://aistudio.google.com/apikey' }, docs: 'https://ai.google.dev/gemini-api/docs/live-api', edition: 'pro' },
  { id: 'phonic', name: 'Phonic', categories: ['voice'], blurb: 'Phonic speech-to-speech for realtime voice in the recorder (Settings → Voice).', fields: [], secret: { label: 'Phonic API key', help: 'https://phonic.ai' }, docs: 'https://docs.phonic.ai', edition: 'pro' },
]

/** The integration that holds each realtime voice service's API key. */
export const REALTIME_INTEGRATION: Record<RealtimeVoiceProvider, VoiceKind> = { openai: 'openairealtime', gemini: 'geminilive', phonic: 'phonic' }

export const integration = (id: IntegrationId) => INTEGRATIONS.find((i) => i.id === id)!

export const TRACKER_IDS = INTEGRATIONS.filter((i) => i.categories.includes('tracker')).map((i) => i.id)
export const TESTMGMT_IDS = INTEGRATIONS.filter((i) => i.categories.includes('testmgmt')).map((i) => i.id)
export const REPO_IDS = INTEGRATIONS.filter((i) => i.categories.includes('repo')).map((i) => i.id)
