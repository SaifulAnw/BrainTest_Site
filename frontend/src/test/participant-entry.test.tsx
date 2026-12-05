import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ParticipantEntryPage } from '../features/participant/ParticipantEntryPage'
import { startParticipantSession } from '../lib/participant-api'
import { saveAttemptSession } from '../lib/participant-session'

vi.mock('../lib/participant-api', () => ({
  startParticipantSession: vi.fn(),
}))

vi.mock('../lib/participant-session', () => ({
  saveAttemptSession: vi.fn(),
}))

function NavigationState() {
  const location = useLocation()
  return <pre data-testid="navigation-state">{JSON.stringify(location.state)}</pre>
}

describe('Participant entry', () => {
  it('shows the expired-session message after redirect', () => {
    render(
      <MemoryRouter initialEntries={['/enter?reason=session-expired']}>
        <ParticipantEntryPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Sesi Anda telah berakhir. Silakan masukkan kembali access token untuk memulai sesi baru.',
    )
  })

  it('continues the current attempt when browser storage rejects session persistence', async () => {
    vi.mocked(saveAttemptSession).mockImplementation(() => {
      throw new Error('Storage unavailable')
    })
    vi.mocked(startParticipantSession).mockResolvedValue({
      session_token: 'participant-session-token',
      resumed: false,
      attempt: { id: 'attempt-1' },
      questions: [],
    } as never)

    render(
      <MemoryRouter initialEntries={['/enter']}>
        <Routes>
          <Route path="/enter" element={<ParticipantEntryPage />} />
          <Route path="/participant/attempts/:attemptId" element={<NavigationState />} />
        </Routes>
      </MemoryRouter>,
    )

    await userEvent.type(screen.getByLabelText('Access token *'), 'access-token')
    await userEvent.type(screen.getByLabelText('Nama lengkap *'), 'Participant')
    await userEvent.click(screen.getByRole('button', { name: 'Mulai sesi' }))

    expect(await screen.findByTestId('navigation-state')).toHaveTextContent('participant-session-token')
    expect(screen.getByTestId('navigation-state')).toHaveTextContent('refresh halaman mungkin tidak dapat melanjutkan')
  })
})
