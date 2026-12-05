export type AssessmentStatus = 'draft' | 'published' | 'archived'
export type ViolationAction = 'warn' | 'flag' | 'terminate'

export interface Assessment {
  id: string
  title: string
  description: string | null
  instructions: string | null
  duration_seconds: number
  passing_score: number
  status: AssessmentStatus
  randomize_questions: boolean
  question_count: number | null
  max_attempts: number
  require_fullscreen: boolean
  disable_copy_paste: boolean
  max_violations: number
  violation_action: ViolationAction
  show_results_to_participant: boolean
  require_email: boolean
  require_participant_id: boolean
  available_from: string | null
  available_until: string | null
  created_by: string
  is_deleted: boolean
  created_at: string
  updated_at: string
}

export interface AssessmentWriteInput {
  title: string
  description?: string | null
  instructions?: string | null
  duration_seconds: number
  passing_score: number
  max_attempts: number
  randomize_questions: boolean
  question_count: number | null
  require_fullscreen: boolean
  disable_copy_paste: boolean
  max_violations: number
  violation_action: ViolationAction
  show_results_to_participant: boolean
  require_email: boolean
  require_participant_id: boolean
  available_from: string | null
  available_until: string | null
}

export interface AssessmentQuestion {
  display_order: number
  question: import('./question').Question
}

export interface AssessmentQuestionListResponse {
  data: AssessmentQuestion[]
  ready: boolean
  issues: string[]
}

export interface PaginationMeta {
  page: number
  per_page: number
  total: number
}

export interface AssessmentListResponse {
  data: Assessment[]
  meta: PaginationMeta
}

export interface AccessTokenCreateInput {
  label?: string | null
  expires_at?: string | null
}

export interface AccessToken {
  id: string
  assessment_id: string
  token: string | null
  label: string | null
  is_active: boolean
  expires_at: string | null
  created_at: string
}
