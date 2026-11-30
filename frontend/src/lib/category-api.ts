import { apiClient } from './api'
import type { Category, CategoryCreateRequest, CategoryListResponse, CategoryUpdateRequest } from '../types/category'

export const categoryApi = {
  list: (params: { page?: number; per_page?: number; search?: string } = {}) =>
    apiClient.get<CategoryListResponse>('/categories', { params }),

  get: (id: string) => apiClient.get<Category>(`/categories/${id}`),

  create: (payload: CategoryCreateRequest) =>
    apiClient.post<Category>('/categories', payload),

  update: (id: string, payload: CategoryUpdateRequest) =>
    apiClient.patch<Category>(`/categories/${id}`, payload),

  delete: (id: string) => apiClient.delete(`/categories/${id}`),
}
