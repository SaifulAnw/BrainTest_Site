export type AssessmentStatus = 'draft' | 'published' | 'archived'

export interface Assessment {
  id: string
  title: string
  description: string | null
  instructions: string | null
  duration_seconds: number
  passing_score: number
  status: AssessmentStatus
  created_at: string
  updated_at: string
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
