import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '../features/auth/AuthContext'

const mocks = vi.hoisted(() => ({
  getRefreshToken: vi.fn(),
  refreshAccessToken: vi.fn(),
  clearSessionTokens: vi.fn(),
  setAccessToken: vi.fn(),
  setRefreshToken: vi.fn(),
  login: vi.fn(),
  me: vi.fn(),
  logout: vi.fn(),
}))

vi.mock('../lib/auth-api', () => ({
  authApi: {
    login: mocks.login,
    me: mocks.me,
    logout: mocks.logout,
  },
}))

vi.mock('../lib/api', () => ({
  getRefreshToken: mocks.getRefreshToken,
  refreshAccessToken: mocks.refreshAccessToken,
  clearSessionTokens: mocks.clearSessionTokens,
  setAccessToken: mocks.setAccessToken,
  setRefreshToken: mocks.setRefreshToken,
}))

function Probe() {
  const auth = useAuth()
  return (
    <div>
      <span>{auth.isInitializing ? 'initializing' : 'ready'}</span>
      <span>{auth.isAuthenticated ? auth.admin?.full_name : 'signed-out'}</span>
      <button onClick={() => auth.logout()}>logout</button>
    </div>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getRefreshToken.mockReturnValue(null)
  mocks.login.mockResolvedValue({ data: { access_token: 'access', refresh_token: 'refresh' } })
  mocks.me.mockResolvedValue({
    data: { id: '1', email: 'admin@example.com', full_name: 'Test Admin', is_active: true, created_at: '2026-11-30T10:00:00Z' },
  })
  mocks.logout.mockResolvedValue({ data: { message: 'Logged out' } })
})

describe('AuthProvider', () => {
  it('starts signed out when no refresh token exists', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(await screen.findByText('signed-out')).toBeInTheDocument()
  })

  it('restores an existing session through refresh and /me', async () => {
    mocks.getRefreshToken.mockReturnValue('refresh')
    mocks.refreshAccessToken.mockResolvedValue('access')

    render(<AuthProvider><Probe /></AuthProvider>)

    await waitFor(() => expect(mocks.refreshAccessToken).toHaveBeenCalledOnce())
    expect(await screen.findByText('Test Admin')).toBeInTheDocument()
  })

  it('clears session when refresh restoration fails', async () => {
    mocks.getRefreshToken.mockReturnValue('refresh')
    mocks.refreshAccessToken.mockResolvedValue(null)

    render(<AuthProvider><Probe /></AuthProvider>)

    expect(await screen.findByText('signed-out')).toBeInTheDocument()
    expect(mocks.clearSessionTokens).toHaveBeenCalled()
  })

  it('clears session after logout', async () => {
    mocks.getRefreshToken.mockReturnValue(null)
    render(<AuthProvider><Probe /></AuthProvider>)
    await screen.findByText('signed-out')

    const logoutButton = screen.getByRole('button', { name: 'logout' })
    logoutButton.click()

    await waitFor(() => expect(mocks.logout).toHaveBeenCalledOnce())
    expect(mocks.clearSessionTokens).toHaveBeenCalled()
  })
})
