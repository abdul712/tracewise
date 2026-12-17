import type { DocsKind, ID, RepoKind, Role, Suite, TestCase, TestMgmtKind } from '@shared/types'
import * as db from '@main/db'
import { bus } from '@main/events'
import type { ExtensionContext, Extension } from '@main/features'
import { onSettingsChange } from '@main/settings'
import { showMainWindow } from '@main/windows'
import { registerFrameworks } from '@shared/codegen/register'
import { integrationTests } from './integration-tests'
import { observabilityLinks } from './integrations/observability'
import { listRepos, triggerJenkins } from './integrations/repos'
import { testManagement } from './integrations/testmgmt'
import { AsanaConnector } from './integrations/trackers/asana'
import { AzureDevOpsConnector } from './integrations/trackers/azuredevops'
import { ClickUpConnector } from './integrations/trackers/clickup'
import { GitLabConnector } from './integrations/trackers/gitlab'
import { YouTrackConnector } from './integrations/trackers/youtrack'
import { startNotifications } from './notify'
import { reportDocx, reportXlsx } from './office'
import { hasFfmpeg, installFfmpeg } from './recorder/ffmpeg'
import { ScreenDriver } from './recorder/screen'
import { VideoCapture } from './recorder/video'
import { replayEvents } from './replay'
import * as runs from './runs'
import * as share from './share'
import { onDefectsChanged, setTrackerStatus, startSync, syncNow } from './sync'
import * as team from './team'
import { voiceAgent } from './voice/agent'
import { realtimeAudio, startRealtime, stopRealtime, testRealtime } from './voice/realtime'

/**
 * Feature modules wired into the core through the contract in `../features.ts`.
 */

registerFrameworks()

let extContext: ExtensionContext | null = null
/** The engine and broadcast, available once the desktop app has started. */
function context(): ExtensionContext {
  if (!extContext) throw new Error('Tracewise is still starting.')
  return extContext
}

const extension: Extension = {
  name: 'Tracewise features',

  handlers: {
    sessions: {
      addComment: (sessionId: ID, stepId: ID, text: string) => team.addComment(sessionId, stepId, text),
    },
    artifacts: {
      email: (sessionId: ID, to?: string) => share.emailReport(sessionId, to),
      publish: (sessionId: ID, kind: DocsKind) => share.publishReport(sessionId, kind),
      pushTestManagement: (sessionId: ID, kind: TestMgmtKind, projectKey: string, folder?: string, planKey?: string, cases?: TestCase[]) =>
        share.pushTestManagement(sessionId, kind, projectKey, folder, planKey, cases),
      testManagementProjects: (kind: TestMgmtKind) => testManagement(kind).projects(),
      pullRequest: (ids: ID[], kind: RepoKind, repo: string, base?: string, path?: string) => share.pullRequest(ids, kind, repo, base, path),
      repos: (kind: RepoKind) => listRepos(kind),
      triggerCi: () => triggerJenkins(),
    },
    trackers: {
      sync: () => syncNow(),
      transition: (defectId: ID, id: string) => {
        return setTrackerStatus(defectId, id)
      },
    },
    runs: {
      replay: (sessionId: ID, opts?: { attempts?: number; headless?: boolean }) => runs.replay(sessionId, opts),
      acceptHealing: (runId: ID, stepIds?: ID[]) => runs.acceptHealing(runId, stepIds),
      secrets: (sessionId: ID) => runs.replaySecrets(sessionId),
      setSecret: (name: string, value: string | null) => runs.setReplaySecret(name, value),
      verify: (defectId: ID) => runs.verifyDefect(defectId),
    },
    suites: {
      save: (s: Partial<Suite> & { name: string }) => runs.saveSuite(s),
      run: (id: ID) => runs.runSuite(id),
    },
    voice: {
      realtimeStart: () => startRealtime(context()),
      realtimeAudio: (pcm: ArrayBuffer) => realtimeAudio(pcm),
      realtimeStop: () => stopRealtime(),
      testRealtime: () => {
        return testRealtime()
      },
    },
    team: {
      signIn: (email: string, password: string) => team.signIn(email, password),
      register: (input: { email: string; password: string; name: string; workspace?: string; invite?: string }) => team.register(input),
      signInSso: (workspace: string) => team.signInSso(workspace),
      signOut: () => team.signOut(),
      members: () => team.members(),
      invite: (email: string, role: Role) => team.invite(email, role),
      setRole: (userId: string, role: Role) => team.setMemberRole(userId, role),
      pull: () => team.pullConfig(),
      push: () => team.pushConfig(),
      share: (sessionId: ID, isPublic: boolean) => team.shareSession(sessionId, { public: isPublic }),
      syncComments: (sessionId: ID) => team.syncComments(sessionId),
      guestReports: () => team.guestReports(),
      triage: (id: string) => team.triageGuestReport(id),
    },
  },

  voice: {
    agent: (text, ctx) => {
      return voiceAgent(text, ctx)
    },
  },

  start(ctx) {
    extContext = ctx
    const { broadcast } = ctx
    replayEvents.on('progress', (run) => broadcast('runs:progress', run))
    onDefectsChanged(() => broadcast('defects:changed', null))
    bus.onEvent('session.ended', (session) => runs.autoAddToSuites(session.id))
    startNotifications()
    team.startTeam()
    startSync()
    onSettingsChange(() => startSync())
  },

  deepLink(route, url, { broadcast }) {
    if (route !== 'auth') return false
    void team.completeSso(url).then(
      () => broadcast('notice', { kind: 'success', text: 'Signed in to your team' }),
      (err: Error) => broadcast('notice', { kind: 'error', text: err.message }),
    )
    showMainWindow('/settings/team')
    return true
  },

  video: {
    available: () => hasFfmpeg(),
    install: () => installFfmpeg(),
    create: (replayMs, fullVideo) => new VideoCapture(replayMs, fullVideo),
  },
  screenDriver: () => new ScreenDriver(),
  trackers: {
    gitlab: () => new GitLabConnector(),
    azuredevops: () => new AzureDevOpsConnector(),
    youtrack: () => new YouTrackConnector(),
    clickup: () => new ClickUpConnector(),
    asana: () => new AsanaConnector(),
  },
  integrationTests: {
    ...integrationTests,
    openairealtime: () => testRealtime('openai'),
    geminilive: () => testRealtime('gemini'),
    phonic: () => testRealtime('phonic'),
  },
  exportFormats: {
    docx: async (d, summary) => ({ data: await reportDocx(d, summary), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' }),
    xlsx: async (d) => ({ data: await reportXlsx(d), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' }),
  },
  observabilityLinks,
  runs: { replay: runs.replay, runSuite: runs.runSuite },
  permissions: { can: team.can },
}

export default extension
