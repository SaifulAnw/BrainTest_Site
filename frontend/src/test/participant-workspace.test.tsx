import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AttemptWorkspaceSkeletonPage } from '../features/participant/AttemptWorkspaceSkeletonPage'
import {
  getParticipantAttemptState,
  recordParticipantIntegrityEvent,
  saveParticipantAnswer,
  submitParticipantAttempt,
} from '../lib/participant-api'
import {
  getAttemptSessionToken,
  loadPersistedAttemptSession,
} from '../lib/participant-session'
import type { ParticipantAttemptInfo, SnapshotQuestion } from '../types/participant'

vi.mock('../lib/participant-api', () => ({
  getParticipantAttemptState: vi.fn(),
  recordParticipantIntegrityEvent: vi.fn(),
  saveParticipantAnswer: vi.fn(),
  submitParticipantAttempt: vi.fn(),
}))

vi.mock('../lib/participant-session', () => ({
  clearAttemptSession: vi.fn(),
  getAttemptSessionToken: vi.fn(() => 'session-token'),
  loadPersistedAttemptSession: vi.fn(() => null),
}))

const attempt: ParticipantAttemptInfo = {
  id: 'attempt-1',
  assessment_id: 'assessment-1',
  assessment_title: 'Participant test',
  status: 'in_progress',
  grading_status: 'not_started',
  started_at: null,
  deadline: null,
  duration_seconds: 600,
  show_results_to_participant: true,
  require_fullscreen: false,
  disable_copy_paste: false,
  max_violations: 5,
  violation_action: 'warn',
}

const questions = [
  {
    question_id: 'question-1',
    display_order: 0,
    question_text: 'Pick an answer',
    question_type: 'multiple_choice' as const,
    points: 1,
    options: [{ id: 'option-1', option_text: 'Answer A' }],
  },
]

function renderWorkspace(attemptInfo: ParticipantAttemptInfo = attempt, questionList: SnapshotQuestion[] = questions) {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/attempts/attempt-1',
          state: { attempt: attemptInfo, questions: questionList },
        },
      ]}
    >
      <Routes>
        <Route path="/attempts/:attemptId" element={<AttemptWorkspaceSkeletonPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAttemptSessionToken).mockReturnValue('session-token')
  vi.mocked(loadPersistedAttemptSession).mockReturnValue(null)
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    value: false,
  })
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: undefined,
  })
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  })
})

function enableFullscreenSupport() {
  Object.defineProperty(document, 'fullscreenEnabled', {
    configurable: true,
    value: true,
  })
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  })
}

describe('Participant attempt workspace', () => {
  it('resumes a valid persisted participant session after a page refresh', async () => {
    vi.mocked(loadPersistedAttemptSession).mockReturnValue({
      token: 'session-token',
      attempt,
      questions,
    })
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt,
      questions,
      saved_answers: [],
      submission: null,
    })

    render(
      <MemoryRouter initialEntries={['/attempts/attempt-1']}>
        <Routes>
          <Route path="/attempts/:attemptId" element={<AttemptWorkspaceSkeletonPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Resumed')).toBeInTheDocument()
    await waitFor(() =>
      expect(getParticipantAttemptState).toHaveBeenCalledWith(
        'attempt-1',
        'session-token',
      ),
    )
  })

  it('shows initial sync and answer-save failures without claiming the answer was saved', async () => {
    vi.mocked(getParticipantAttemptState).mockRejectedValue(new Error('Sync unavailable'))
    vi.mocked(saveParticipantAnswer).mockRejectedValue(new Error('Write unavailable'))

    renderWorkspace()

    expect(await screen.findByRole('alert')).toHaveTextContent('Sync unavailable')
    await userEvent.click(screen.getByRole('button', { name: /Answer A/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Write unavailable')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('confirms an answer only after the backend save succeeds', async () => {
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt,
      questions,
      saved_answers: [],
      submission: null,
    })
    vi.mocked(saveParticipantAnswer).mockResolvedValue({} as never)

    renderWorkspace()
    await userEvent.click(await screen.findByRole('button', { name: /Answer A/ }))

    expect(await screen.findByRole('status')).toHaveTextContent('Jawaban berhasil tersimpan ke server.')
  })

  it('restores, saves, and submits free-text essay answers as pending grading', async () => {
    const essayQuestions: SnapshotQuestion[] = [{
      question_id: 'essay-1',
      display_order: 0,
      question_text: 'Explain your reasoning.',
      question_type: 'essay',
      points: 5,
      options: [],
    }]
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt,
      questions: essayQuestions,
      saved_answers: [{ question_id: 'essay-1', selected_option_id: null, answer_text: 'A prior draft', responded_at: null }],
      submission: null,
    })
    vi.mocked(saveParticipantAnswer).mockResolvedValue({} as never)
    vi.mocked(submitParticipantAttempt).mockResolvedValue({
      attempt_id: 'attempt-1',
      status: 'submitted',
      submission_type: 'manual',
      grading_status: 'pending',
      submitted_at: '2026-12-04T10:00:00',
      total_score: null,
      max_possible_score: null,
      percentage: null,
      correct_count: null,
      incorrect_count: null,
      unanswered_count: null,
      passed: null,
      show_results_to_participant: true,
    })

    renderWorkspace(attempt, essayQuestions)
    const answer = await screen.findByRole('textbox', { name: 'Essay answer 1' })
    await waitFor(() => expect(answer).toHaveValue('A prior draft'))
    await userEvent.clear(answer)
    await userEvent.type(answer, 'A complete explanation.')
    await userEvent.click(screen.getByRole('button', { name: 'Submit assessment' }))

    await waitFor(() => expect(submitParticipantAttempt).toHaveBeenCalledWith('attempt-1', 'session-token'))
    expect(saveParticipantAnswer).toHaveBeenCalledWith(
      'attempt-1',
      expect.objectContaining({ question_id: 'essay-1', selected_option_id: null, answer_text: 'A complete explanation.' }),
      'session-token',
    )
    expect(await screen.findByText(/menunggu penilaian manual Admin/)).toBeInTheDocument()
    expect(screen.queryByText('0 / 0')).not.toBeInTheDocument()
  })

  it('blocks clipboard actions and locks the workspace when integrity policy terminates the attempt', async () => {
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt: {
        ...attempt,
        disable_copy_paste: true,
        max_violations: 1,
        violation_action: 'terminate',
      },
      questions,
      saved_answers: [],
      submission: null,
    })
    vi.mocked(recordParticipantIntegrityEvent).mockResolvedValue({
      event_id: 'event-1',
      violation_count: 1,
      max_violations: 1,
      integrity_review_status: 'no_issues',
      attempt_status: 'terminated',
      action_applied: 'terminate',
      duplicate: false,
    })

    renderWorkspace({
      ...attempt,
      disable_copy_paste: true,
      max_violations: 1,
      violation_action: 'terminate',
    })
    await screen.findByText('Questions in snapshot:')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    const copyEvent = new window.Event('copy', { cancelable: true })
    act(() => document.dispatchEvent(copyEvent))

    expect(copyEvent.defaultPrevented).toBe(true)
    expect(await screen.findByText('Attempt dihentikan karena batas pelanggaran tercapai.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Answer A/ })).toBeDisabled()
    expect(recordParticipantIntegrityEvent).toHaveBeenCalledWith(
      'attempt-1',
      expect.objectContaining({ event_type: 'copy_blocked' }),
      'session-token',
    )
  })

  it('submits fullscreen exits and hidden-tab events', async () => {
    enableFullscreenSupport()
    const fullscreenAttempt = { ...attempt, require_fullscreen: true }
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt: fullscreenAttempt,
      questions,
      saved_answers: [],
      submission: null,
    })
    vi.mocked(recordParticipantIntegrityEvent).mockResolvedValue({
      event_id: 'event-1',
      violation_count: 1,
      max_violations: 5,
      integrity_review_status: 'no_issues',
      attempt_status: 'in_progress',
      action_applied: 'none',
      duplicate: false,
    })

    renderWorkspace(fullscreenAttempt)
    await screen.findByText('Questions in snapshot:')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

    act(() => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: document.body,
      })
      document.dispatchEvent(new window.Event('fullscreenchange'))
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: null,
      })
      document.dispatchEvent(new window.Event('fullscreenchange'))
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      })
      document.dispatchEvent(new window.Event('visibilitychange'))
    })

    await waitFor(() => expect(recordParticipantIntegrityEvent).toHaveBeenCalledTimes(2))
    expect(recordParticipantIntegrityEvent).toHaveBeenNthCalledWith(
      1,
      'attempt-1',
      expect.objectContaining({ event_type: 'fullscreen_exit' }),
      'session-token',
    )
    expect(recordParticipantIntegrityEvent).toHaveBeenNthCalledWith(
      2,
      'attempt-1',
      expect.objectContaining({ event_type: 'tab_hidden' }),
      'session-token',
    )
  })

  it('requires fullscreen before enabling answers', async () => {
    enableFullscreenSupport()
    const fullscreenAttempt = { ...attempt, require_fullscreen: true }
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt: fullscreenAttempt,
      questions,
      saved_answers: [],
      submission: null,
    })

    renderWorkspace(fullscreenAttempt)

    expect(await screen.findByRole('button', { name: 'Aktifkan fullscreen' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Answer A/ })).toBeDisabled()
  })

  it('keeps the assessment usable and records tab changes when fullscreen is unavailable', async () => {
    const fullscreenAttempt = { ...attempt, require_fullscreen: true }
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt: fullscreenAttempt,
      questions,
      saved_answers: [],
      submission: null,
    })
    vi.mocked(saveParticipantAnswer).mockResolvedValue({} as never)
    vi.mocked(recordParticipantIntegrityEvent).mockResolvedValue({
      event_id: 'event-1',
      violation_count: 1,
      max_violations: 5,
      integrity_review_status: 'no_issues',
      attempt_status: 'in_progress',
      action_applied: 'none',
      duplicate: false,
    })

    renderWorkspace(fullscreenAttempt)

    expect(await screen.findByText(/Fullscreen tidak tersedia pada browser ini/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aktifkan fullscreen' })).not.toBeInTheDocument()
    const answerButton = screen.getByRole('button', { name: /Answer A/ })
    expect(answerButton).toBeEnabled()
    await userEvent.click(answerButton)
    expect(await screen.findByText('Jawaban berhasil tersimpan ke server.')).toBeInTheDocument()

    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      })
      document.dispatchEvent(new window.Event('visibilitychange'))
    })

    await waitFor(() => expect(recordParticipantIntegrityEvent).toHaveBeenCalledTimes(1))
    expect(recordParticipantIntegrityEvent).toHaveBeenCalledWith(
      'attempt-1',
      expect.objectContaining({ event_type: 'tab_hidden' }),
      'session-token',
    )
  })

  it('unlocks the assessment when the browser rejects a fullscreen request', async () => {
    enableFullscreenSupport()
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error('Fullscreen denied')),
    })
    const fullscreenAttempt = { ...attempt, require_fullscreen: true }
    vi.mocked(getParticipantAttemptState).mockResolvedValue({
      attempt: fullscreenAttempt,
      questions,
      saved_answers: [],
      submission: null,
    })

    renderWorkspace(fullscreenAttempt)
    await userEvent.click(await screen.findByRole('button', { name: 'Aktifkan fullscreen' }))

    expect(await screen.findByText(/Fullscreen tidak tersedia pada browser ini/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Answer A/ })).toBeEnabled()
  })
})
