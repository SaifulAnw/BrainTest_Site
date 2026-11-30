import { apiClient } from './api'
import type { AssessmentListResponse, AssessmentStatus } from '../types/assessment'

export const assessmentApi = {
  list: (params: { page?: number; per_page?: number; status?: AssessmentStatus | null; search?: string } = {}) =>
    apiClient.get<AssessmentListResponse>('/assessments', { params }),
}
