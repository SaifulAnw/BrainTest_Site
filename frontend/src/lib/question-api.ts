import { apiClient } from './api'
import type { Question, QuestionListResponse, QuestionWriteInput } from '../types/question'

export const questionApi = {
  list: (params: {
    page?: number
    per_page?: number
    search?: string
    category_id?: string
    difficulty?: 'easy' | 'medium' | 'hard'
  } = {}) => apiClient.get<QuestionListResponse>('/questions', { params }),

  get: (id: string) => apiClient.get<Question>(`/questions/${id}`),

  create: (payload: QuestionWriteInput) => apiClient.post<Question>('/questions', payload),

  update: (id: string, payload: QuestionWriteInput) =>
    apiClient.patch<Question>(`/questions/${id}`, payload),

  delete: (id: string) => apiClient.delete(`/questions/${id}`),
}
