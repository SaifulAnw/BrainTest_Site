import { apiClient } from './api'
import type { AdminProfile, LoginRequest, TokenResponse } from '../types/auth'

export const authApi = {
  login: (payload: LoginRequest) =>
    apiClient.post<TokenResponse>('/auth/login', payload),

  me: () => apiClient.get<AdminProfile>('/auth/me'),

  refresh: (refreshToken: string) =>
    apiClient.post<TokenResponse>('/auth/refresh', { refresh_token: refreshToken }),

  logout: () => apiClient.post<{ message: string }>('/auth/logout'),
}
