import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'
import { navigateTo } from './navigation'
import { clearAttemptSession } from './participant-session'

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api/v1'
const REFRESH_KEY = 'braintest.refresh_token'

let accessToken: string | null = null
let refreshPromise: Promise<string | null> | null = null

export const setAccessToken = (token: string | null) => {
  accessToken = token
}

export const getRefreshToken = () => {
  try {
    return sessionStorage.getItem(REFRESH_KEY)
  } catch {
    throw new Error('Browser session storage is unavailable. Enable storage to keep the admin session.')
  }
}

export const setRefreshToken = (token: string | null) => {
  try {
    if (token) sessionStorage.setItem(REFRESH_KEY, token)
    else sessionStorage.removeItem(REFRESH_KEY)
  } catch {
    throw new Error('Browser session storage is unavailable. Enable storage to keep the admin session.')
  }
}

export const clearSessionTokens = () => {
  accessToken = null
  try {
    setRefreshToken(null)
  } catch {
    // In-memory authentication is cleared even when the browser denies storage cleanup.
  }
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

const refreshClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

export const refreshAccessToken = async (): Promise<string | null> => {
  if (refreshPromise) return refreshPromise

  refreshPromise = (async () => {
    try {
      const refreshToken = getRefreshToken()
      if (!refreshToken) return null

      const response = await refreshClient.post('/auth/refresh', { refresh_token: refreshToken })
      accessToken = response.data.access_token
      setRefreshToken(response.data.refresh_token)
      return accessToken
    } catch {
      clearSessionTokens()
      return null
    } finally {
      refreshPromise = null
    }
  })()

  return refreshPromise
}

apiClient.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`
  return config
})

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean }

const isParticipantRequest = (url: string) => /(?:^|\/)participant(?:\/|$)/.test(url)
const participantAttemptId = (url: string) =>
  url.match(/(?:^|\/)participant\/attempts\/([^/?#]+)/)?.[1]

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryConfig | undefined
    const status = error.response?.status
    const url = originalRequest?.url ?? ''

    if (
      status !== 401 ||
      !originalRequest ||
      url.includes('/auth/login') ||
      url.includes('/auth/refresh')
    ) {
      return Promise.reject(error)
    }

    if (isParticipantRequest(url)) {
      const attemptId = participantAttemptId(url)
      if (attemptId) {
        clearAttemptSession(attemptId)
        navigateTo('/enter?reason=session-expired')
      }
      return Promise.reject(error)
    }

    if (originalRequest._retry) return Promise.reject(error)

    originalRequest._retry = true
    const token = await refreshAccessToken()
    if (!token) {
      clearSessionTokens()
      if (window.location.pathname !== '/login') navigateTo('/login')
      return Promise.reject(error)
    }

    originalRequest.headers.Authorization = `Bearer ${token}`
    return apiClient(originalRequest)
  },
)

export const getApiErrorMessage = (error: unknown, fallback = 'An unexpected error occurred.') => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { error?: { message?: string } } | undefined
    return data?.error?.message ?? (error.message || fallback)
  }
  if (error instanceof Error && error.message) return error.message
  return fallback
}
