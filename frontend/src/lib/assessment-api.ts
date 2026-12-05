import { apiClient } from './api'
import type { AccessToken, AccessTokenCreateInput, Assessment, AssessmentListResponse, AssessmentQuestion, AssessmentQuestionListResponse, AssessmentStatus, AssessmentWriteInput } from '../types/assessment'

export const assessmentApi = {
  list: (params: { page?: number; per_page?: number; status?: AssessmentStatus | null; search?: string } = {}) =>
    apiClient.get<AssessmentListResponse>('/assessments', { params }),
  get: (id: string) => apiClient.get<Assessment>(`/assessments/${id}`),
  create: (payload: AssessmentWriteInput) => apiClient.post<Assessment>('/assessments', payload),
  update: (id: string, payload: AssessmentWriteInput) => apiClient.patch<Assessment>(`/assessments/${id}`, payload),
  delete: (id: string) => apiClient.delete(`/assessments/${id}`),
  listQuestions: (id: string) => apiClient.get<AssessmentQuestionListResponse>(`/assessments/${id}/questions`),
  addQuestion: (id: string, questionId: string) =>
    apiClient.post<AssessmentQuestion>(`/assessments/${id}/questions/${questionId}`),
  removeQuestion: (id: string, questionId: string) =>
    apiClient.delete(`/assessments/${id}/questions/${questionId}`),
  reorderQuestions: (id: string, questionIds: string[]) =>
    apiClient.patch<AssessmentQuestionListResponse>(`/assessments/${id}/questions/reorder`, { question_ids: questionIds }),
  publish: (id: string) => apiClient.post<Assessment>(`/assessments/${id}/publish`),
  unpublish: (id: string) => apiClient.post<Assessment>(`/assessments/${id}/unpublish`),
  archive: (id: string) => apiClient.post<Assessment>(`/assessments/${id}/archive`),
  listTokens: (id: string) => apiClient.get<AccessToken[]>(`/assessments/${id}/tokens`),
  generateToken: (id: string, payload: AccessTokenCreateInput) =>
    apiClient.post<AccessToken>(`/assessments/${id}/tokens`, payload),
  toggleToken: (id: string, tokenId: string, isActive: boolean) =>
    apiClient.patch<AccessToken>(`/assessments/${id}/tokens/${tokenId}`, { is_active: isActive }),
  deleteToken: (id: string, tokenId: string) =>
    apiClient.delete(`/assessments/${id}/tokens/${tokenId}`),
}
