import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { authApi } from '../../lib/auth-api'
import { clearSessionTokens, getRefreshToken, refreshAccessToken, setAccessToken, setRefreshToken } from '../../lib/api'
import type { AdminProfile, LoginRequest } from '../../types/auth'

interface AuthContextValue {
  admin: AdminProfile | null
  isAuthenticated: boolean
  isInitializing: boolean
  login: (payload: LoginRequest) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AdminProfile | null>(null)
  const [isInitializing, setIsInitializing] = useState(true)

  const clearSession = useCallback(() => {
    clearSessionTokens()
    setAdmin(null)
  }, [])

  useEffect(() => {
    let active = true

    const hydrate = async () => {
      if (!getRefreshToken()) {
        if (active) setIsInitializing(false)
        return
      }

      try {
        const accessToken = await refreshAccessToken()
        if (!accessToken) {
          if (active) clearSession()
          return
        }
        const response = await authApi.me()
        if (active) setAdmin(response.data)
      } catch {
        if (active) clearSession()
      } finally {
        if (active) setIsInitializing(false)
      }
    }

    hydrate()
    return () => { active = false }
  }, [clearSession])

  const login = useCallback(async (payload: LoginRequest) => {
    const response = await authApi.login(payload)
    setAccessToken(response.data.access_token)
    setRefreshToken(response.data.refresh_token)

    try {
      const meResponse = await authApi.me()
      setAdmin(meResponse.data)
    } catch (error) {
      clearSession()
      throw error
    }
  }, [clearSession])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      clearSession()
    }
  }, [clearSession])

  const value = useMemo<AuthContextValue>(() => ({
    admin,
    isAuthenticated: Boolean(admin),
    isInitializing,
    login,
    logout,
  }), [admin, isInitializing, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
