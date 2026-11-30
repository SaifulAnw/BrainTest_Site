import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api/v1'
const REFRESH_KEY = 'braintest.refresh_token'

let accessToken: string | null = null
let refreshPromise: Promise<string | null> | null = null

export const setAccessToken = (token: string | null) => {
  accessToken = token
}

export const getRefreshToken = () => sessionStorage.getItem(REFRESH_KEY)

export const setRefreshToken = (token: string | null) => {
  if (token) sessionStorage.setItem(REFRESH_KEY, token)
  else sessionStorage.removeItem(REFRESH_KEY)
}

export const clearSessionTokens = () => {
  accessToken = null
  setRefreshToken(null)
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
    const refreshToken = getRefreshToken()
    if (!refreshToken) return null

    try {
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

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryConfig | undefined
    const status = error.response?.status
    const url = originalRequest?.url ?? ''

    if (
      status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      url.includes('/auth/login') ||
      url.includes('/auth/refresh')
    ) {
      return Promise.reject(error)
    }

    originalRequest._retry = true
    const token = await refreshAccessToken()
    if (!token) {
      if (window.location.pathname !== '/login') window.location.assign('/login')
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
  return fallback
}
