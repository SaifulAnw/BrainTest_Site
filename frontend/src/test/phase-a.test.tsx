import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProtectedRoute, PublicOnlyRoute } from '../router/guards'
import { LoginPage } from '../features/auth/LoginPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { assessmentApi } from '../lib/assessment-api'

const authMock = vi.hoisted(() => ({
  login: vi.fn(),
  logout: vi.fn(),
  admin: null as null | { id: string; email: string; full_name: string; is_active: boolean; created_at: string },
  isAuthenticated: false,
  isInitializing: false,
}))

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => authMock,
}))

vi.mock('../lib/assessment-api', () => ({
  assessmentApi: {
    list: vi.fn(),
  },
}))

beforeEach(() => {
  authMock.login.mockReset()
  authMock.logout.mockReset()
  authMock.admin = null
  authMock.isAuthenticated = false
  authMock.isInitializing = false
  vi.mocked(assessmentApi.list).mockReset()
})

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <DashboardPage />
    </QueryClientProvider>,
  )
}

describe('Phase A authentication routing', () => {
  it('validates login fields', async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Password is required')).toBeInTheDocument()
  })

  it('redirects unauthenticated users from protected routes', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/admin" element={<div>Admin content</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  it('allows authenticated users into protected routes', () => {
    authMock.isAuthenticated = true
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/admin" element={<div>Admin content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByText('Admin content')).toBeInTheDocument()
  })

  it('redirects authenticated users away from login', () => {
    authMock.isAuthenticated = true
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route element={<PublicOnlyRoute />}>
            <Route path="/login" element={<div>Login page</div>} />
          </Route>
          <Route path="/admin" element={<div>Admin content</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByText('Admin content')).toBeInTheDocument()
  })
})

describe('Phase A dashboard', () => {
  it('shows loading and successful real assessment data', async () => {
    vi.mocked(assessmentApi.list)
      .mockResolvedValueOnce({ data: { data: [], meta: { page: 1, per_page: 1, total: 2 } } } as never)
      .mockResolvedValueOnce({ data: { data: [], meta: { page: 1, per_page: 1, total: 3 } } } as never)
      .mockResolvedValueOnce({ data: { data: [], meta: { page: 1, per_page: 1, total: 1 } } } as never)
      .mockResolvedValueOnce({
        data: {
          data: [{ id: '1', title: 'Recent assessment', status: 'draft', created_at: '2026-11-30T10:00:00Z' }],
          meta: { page: 1, per_page: 5, total: 1 },
        },
      } as never)

    renderDashboard()
    expect(screen.getByLabelText('Loading dashboard')).toBeInTheDocument()
    expect(await screen.findByText('Recent assessment')).toBeInTheDocument()
  })

  it('shows an empty recent-assessment state', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue({
      data: { data: [], meta: { page: 1, per_page: 1, total: 0 } },
    } as never)

    renderDashboard()
    expect(await screen.findByText('No assessments yet')).toBeInTheDocument()
  })

  it('shows an actionable API error state', async () => {
    vi.mocked(assessmentApi.list).mockRejectedValue(new Error('Network unavailable'))
    renderDashboard()

    expect(await screen.findByText('Unable to load dashboard')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('submits valid login credentials', async () => {
    authMock.login.mockResolvedValue(undefined)
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret123!')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(authMock.login).toHaveBeenCalledWith({
      email: 'admin@example.com',
      password: 'Secret123!',
    }))
  })
})
