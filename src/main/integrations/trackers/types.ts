import type { ConnectionTestResult, TrackerMeta } from '@shared/api'
import type { DefectDraft, DuplicateCandidate, FileResult } from '@shared/types'

export interface Attachment {
  filename: string
  mime: string
  data: Buffer
}

export interface FileFields {
  projectKey?: string
  issueType?: string
  target?: string
  labels?: string[]
  components?: string[]
  assignee?: string
  priority?: string
  /** Tracker-specific extra fields (Jira customfield ids or names). */
  customFields?: Record<string, string>
}

export interface IssueStatus {
  key: string
  status: string
  resolved: boolean
}

/** Typed connector contract every defect tracker implements. */
export interface TrackerConnector {
  test(): Promise<ConnectionTestResult>
  meta(projectKey?: string): Promise<TrackerMeta>
  file(defect: DefectDraft, attachments: Attachment[], fields: FileFields): Promise<FileResult>
  /** Open issues likely to describe the same problem. */
  search(text: string, fields: FileFields): Promise<DuplicateCandidate[]>
  statuses(keys: string[]): Promise<IssueStatus[]>
  comment(key: string, text: string, attachments?: Attachment[]): Promise<void>
  /** Available status changes, and applying one (two-way sync). */
  transitions(key: string): Promise<{ id: string; name: string }[]>
  transition(key: string, id: string): Promise<void>
}
