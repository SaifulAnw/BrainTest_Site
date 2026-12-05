import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosResponse,
} from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  navigateTo: vi.fn(),
}))

vi.mock('../lib/navigation', () => ({
  navigateTo: mocks.navigateTo,
}))

import {
  apiClient,
  clearSessionTokens,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from '../lib/api'

const unauthorizedAdapter: AxiosAdapter = async (config) => {
  const response: AxiosResponse = {
    data: { error: { message: 'Session expired' } },
    status: 401,
    statusText: 'Unauthorized',
    headers: new AxiosHeaders(),
    config,
  }
  throw new AxiosError('Unauthorized', AxiosError.ERR_BAD_REQUEST, config, undefined, response)
}

beforeEach(() => {
  vi.clearAllMocks()
  clearSessionTokens()
  sessionStorage.clear()
})

describe('API authentication redirects', () => {
  it('surfaces storage denial instead of leaving admin authentication initialization pending', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError')
    })

    expect(() => getRefreshToken()).toThrow('Browser session storage is unavailable')
    getItem.mockRestore()
  })

  it('clears admin tokens and redirects an admin 401 to admin login', async () => {
    setAccessToken('expired-admin-access')

    await expect(
      apiClient.get('/admin/assessments', { adapter: unauthorizedAdapter }),
    ).rejects.toMatchObject({ response: { status: 401 } })

    expect(getRefreshToken()).toBeNull()
    expect(mocks.navigateTo).toHaveBeenCalledWith('/login')
  })

  it('clears an expired participant attempt and redirects to participant entry', async () => {
    setAccessToken('still-valid-admin-access')
    setRefreshToken('still-valid-admin-refresh')
    sessionStorage.setItem('braintest_m4_session:attempt-1', 'expired-participant-token')
    sessionStorage.setItem('braintest_m4_session_payload:attempt-1', '{"token":"expired"}')
    sessionStorage.setItem('braintest_m4_workspace:attempt-1', '{"essayAnswers":{}}')

    await expect(
      apiClient.get('/participant/attempts/attempt-1/state', {
        headers: { 'X-Participant-Session': 'expired-participant-token' },
        adapter: unauthorizedAdapter,
      }),
    ).rejects.toMatchObject({ response: { status: 401 } })

    expect(sessionStorage.getItem('braintest_m4_session:attempt-1')).toBeNull()
    expect(sessionStorage.getItem('braintest_m4_session_payload:attempt-1')).toBeNull()
    expect(sessionStorage.getItem('braintest_m4_workspace:attempt-1')).toBeNull()
    expect(getRefreshToken()).toBe('still-valid-admin-refresh')
    expect(mocks.navigateTo).toHaveBeenCalledWith('/enter?reason=session-expired')
  })

  it('does not treat a participant entry 401 as an admin authentication failure', async () => {
    setRefreshToken('still-valid-admin-refresh')

    await expect(
      apiClient.post('/participant/sessions/start', {}, { adapter: unauthorizedAdapter }),
    ).rejects.toMatchObject({ response: { status: 401 } })

    expect(getRefreshToken()).toBe('still-valid-admin-refresh')
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })
})
