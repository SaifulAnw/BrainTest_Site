import { apiClient } from './api'

export interface AdminAttemptSummary {
  total_attempts: number
  total_participants: number
  created_count: number
  in_progress_count: number
  submitted_count: number
  completed_attempts: number
  pending_grading_count: number
  expired_count: number
  terminated_count: number
  completion_rate: number
  average_percentage: number
  highest_percentage: number
  lowest_percentage: number
  pass_rate: number
  failure_rate: number
}

export interface AdminAttemptListItem {
  id: string
  assessment_id: string
  assessment_title: string
  participant_id: string
  participant_name: string
  participant_code: string | null
  status: string
  submission_type: 'manual' | 'timeout'
  grading_status: 'not_started' | 'pending' | 'complete'
  started_at: string | null
  deadline: string | null
  submitted_at: string | null
  total_duration_seconds?: number | null
  total_score: number | null
  max_possible_score: number | null
  percentage: number | null
  passed: boolean | null
}

export interface AdminAttemptListResponse {
  summary: AdminAttemptSummary
  score_distribution: AdminAttemptScoreBucket[]
  question_analysis: AdminAttemptQuestionAnalysis[]
  items: AdminAttemptListItem[]
  total: number
  page: number
  per_page: number
}

export interface AdminAttemptScoreBucket {
  label: string
  participant_count: number
}

export interface AdminAttemptQuestionAnalysis {
  question_id: string
  question_text: string
  question_type: 'multiple_choice' | 'essay'
  attempt_count: number
  graded_count: number
  pending_grading_count: number
  correct_count: number
  incorrect_count: number
  unanswered_count: number
  correct_percentage: number | null
  average_score: number | null
}

export interface AdminAttemptQuestionReview {
  question_id: string
  display_order: number
  question_text: string
  question_type: 'multiple_choice' | 'essay'
  points: number
  reference_answer: string | null
  rubric: string | null
  selected_option_id: string | null
  selected_option_text: string | null
  answer_text: string | null
  is_correct: boolean | null
  answer_key_available: boolean
  correct_option_text: string | null
  score_earned: number | null
  grading_status: 'not_started' | 'pending' | 'not_required' | 'graded'
  grading_feedback: string | null
  graded_by: string | null
  graded_at: string | null
  time_spent_seconds?: number | null
  responded_at?: string | null
}

export interface AdminAttemptDetailResponse {
  attempt: AdminAttemptListItem
  violation_count: number
  integrity_review_status: string
  integrity_events: AdminIntegrityEvent[]
  correct_count: number | null
  incorrect_count: number | null
  unanswered_count: number | null
  questions: AdminAttemptQuestionReview[]
}

export interface AdminIntegrityEvent {
  id: string
  event_type: string
  severity: string
  duration_seconds: number | null
  occurred_at: string
}

export interface ListAdminAttemptsParams {
  page?: number
  per_page?: number
  status?: string
  assessment_id?: string
  search?: string
  date_from?: string
  date_to?: string
}

// Alias opsional agar kompatibel jika halaman mengimpor AdminAttemptRow
export type AdminAttemptRow = AdminAttemptListItem

export const adminAttemptApi = {
  list(params?: ListAdminAttemptsParams) {
    return apiClient.get<AdminAttemptListResponse>('/admin/attempts', { params })
  },
  getDetail(attemptId: string) {
    return apiClient.get<AdminAttemptDetailResponse>(`/admin/attempts/${attemptId}`)
  },
  gradeQuestion(attemptId: string, questionId: string, payload: { score: number; feedback: string | null }) {
    return apiClient.put<AdminAttemptQuestionReview>(
      `/admin/attempts/${attemptId}/questions/${questionId}/grade`,
      payload,
    )
  },
}