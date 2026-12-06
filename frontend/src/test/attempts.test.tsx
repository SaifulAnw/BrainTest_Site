import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AttemptDetailPage } from '../features/attempts/AttemptDetailPage'
import { AttemptsPage } from '../features/attempts/AttemptsPage'
import { adminAttemptApi } from '../lib/attempt-api'
import { assessmentApi } from '../lib/assessment-api'

vi.mock('../lib/attempt-api', () => ({
  adminAttemptApi: {
    list: vi.fn(),
    getDetail: vi.fn(),
    gradeQuestion: vi.fn(),
  },
}))

vi.mock('../lib/assessment-api', () => ({
  assessmentApi: {
    list: vi.fn(),
  },
}))

beforeEach(() => {
  vi.mocked(adminAttemptApi.list).mockReset()
  vi.mocked(adminAttemptApi.getDetail).mockReset()
  vi.mocked(adminAttemptApi.gradeQuestion).mockReset()
  vi.mocked(assessmentApi.list).mockReset()
})

describe('Attempts analytics', () => {
  it('renders API summary values and empty state', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue({
      data: { data: [], meta: { page: 1, per_page: 100, total: 0 } },
    } as never)
    vi.mocked(adminAttemptApi.list).mockResolvedValue({
      data: {
        summary: {
          total_attempts: 4,
          total_participants: 2,
          created_count: 0,
          in_progress_count: 1,
          submitted_count: 2,
          completed_attempts: 2,
          pending_grading_count: 0,
          expired_count: 1,
          terminated_count: 0,
          completion_rate: 50,
          average_percentage: 60,
          highest_percentage: 80,
          lowest_percentage: 40,
          pass_rate: 50,
          failure_rate: 50,
        },
        score_distribution: [
          { label: '0–20%', participant_count: 0 },
          { label: '21–40%', participant_count: 1 },
          { label: '41–60%', participant_count: 0 },
          { label: '61–80%', participant_count: 0 },
          { label: '81–100%', participant_count: 0 },
        ],
        question_analysis: [{
          question_id: 'q1',
          question_text: 'Snapshot question text',
          question_type: 'multiple_choice',
          attempt_count: 2,
          graded_count: 2,
          pending_grading_count: 0,
          correct_count: 1,
          incorrect_count: 0,
          unanswered_count: 1,
          correct_percentage: 50,
          average_score: null,
        }],
        items: [],
        total: 0,
        page: 1,
        per_page: 20,
      },
    } as never)

    render(
      <MemoryRouter>
        <AttemptsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('2 participants')).toBeInTheDocument()
    expect(screen.getByText(/Completion: 50.0%/)).toBeInTheDocument()
    expect(screen.getByText('Belum ada data attempt yang cocok dengan filter saat ini.')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: '21–40% score bucket' })).toHaveAttribute('aria-valuenow', '1')
    expect(screen.getByText('Snapshot question text')).toBeInTheDocument()
    expect(screen.getByText('50.0%')).toBeInTheDocument()
  })

  it('renders an API error state', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue({
      data: { data: [], meta: { page: 1, per_page: 100, total: 0 } },
    } as never)
    vi.mocked(adminAttemptApi.list).mockRejectedValue(new Error('Analytics unavailable'))

    render(
      <MemoryRouter>
        <AttemptsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('Analytics unavailable')
  })

  it('lists timed-out attempts as auto-submitted and pending grading', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue({
      data: { data: [], meta: { page: 1, per_page: 100, total: 0 } },
    } as never)
    vi.mocked(adminAttemptApi.list).mockResolvedValue({
      data: {
        summary: {
          total_attempts: 1,
          total_participants: 1,
          created_count: 0,
          in_progress_count: 0,
          submitted_count: 1,
          completed_attempts: 0,
          pending_grading_count: 1,
          expired_count: 0,
          terminated_count: 0,
          completion_rate: 0,
          average_percentage: 0,
          highest_percentage: 0,
          lowest_percentage: 0,
          pass_rate: 0,
          failure_rate: 0,
        },
        score_distribution: [],
        question_analysis: [],
        items: [{
          id: 'timeout-1',
          assessment_id: 'assessment-1',
          assessment_title: 'Essay assessment',
          participant_id: 'participant-1',
          participant_name: 'Timeout Participant',
          participant_code: null,
          status: 'submitted',
          submission_type: 'timeout',
          grading_status: 'pending',
          started_at: '2026-12-04T09:00:00',
          deadline: '2026-12-04T10:00:00',
          submitted_at: '2026-12-04T10:00:00',
          total_score: null,
          max_possible_score: 5,
          percentage: null,
          passed: null,
        }],
        total: 1,
        page: 1,
        per_page: 20,
      },
    } as never)

    render(
      <MemoryRouter>
        <AttemptsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Timeout Participant')).toBeInTheDocument()
    expect(screen.getByText('Auto (deadline)')).toBeInTheDocument()
    expect(screen.getByText('Pending grading')).toBeInTheDocument()
  })

  it('renders snapshot option text and does not invent a legacy answer key', async () => {
    vi.mocked(adminAttemptApi.getDetail).mockResolvedValue({
      data: {
        violation_count: 1,
        integrity_review_status: 'flagged',
        integrity_events: [{
          id: 'event-1',
          event_type: 'tab_hidden',
          severity: 'low',
          duration_seconds: null,
          occurred_at: '2026-12-03T10:00:00',
        }],
        attempt: {
          id: 'attempt-1',
          assessment_id: 'assessment-1',
          assessment_title: 'Assessment',
          participant_id: 'participant-1',
          participant_name: 'Participant',
          participant_code: null,
          status: 'submitted',
          submission_type: 'manual',
          grading_status: 'complete',
          started_at: null,
          deadline: null,
          submitted_at: null,
          total_score: 0,
          max_possible_score: 1,
          percentage: 0,
          passed: false,
        },
        correct_count: 0,
        incorrect_count: 1,
        unanswered_count: 0,
        questions: [{
          question_id: 'question-1',
          display_order: 0,
          question_text: 'Old snapshot question',
          question_type: 'multiple_choice',
          points: 1,
          reference_answer: null,
          rubric: null,
          selected_option_id: 'option-1',
          selected_option_text: 'Selected snapshot answer',
          answer_text: null,
          is_correct: false,
          score_earned: 0,
          grading_status: 'not_required',
          grading_feedback: null,
          graded_by: null,
          graded_at: null,
          time_spent_seconds: 8,
          responded_at: null,
          answer_key_available: false,
          correct_option_text: null,
        }],
      },
    } as never)

    render(
      <MemoryRouter initialEntries={['/admin/attempts/attempt-1']}>
        <Routes>
          <Route path="/admin/attempts/:attemptId" element={<AttemptDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Selected snapshot answer')).toBeInTheDocument()
    expect(screen.getByText('Kunci jawaban historis tidak tersedia untuk attempt ini.')).toBeInTheDocument()
    expect(screen.getByText('Salah')).toBeInTheDocument()
    expect(screen.getByText('Violation count')).toBeInTheDocument()
    expect(screen.getByText('Violation count').parentElement).toHaveTextContent('1')
    expect(screen.getByText('tab hidden')).toBeInTheDocument()
    expect(screen.getByText('flagged')).toBeInTheDocument()
    expect(screen.queryByText('option-1')).not.toBeInTheDocument()
  })

  it('lets an admin grade an essay and refreshes the attempt detail', async () => {
    const pendingDetail = {
      attempt: {
        id: 'attempt-essay',
        assessment_id: 'assessment-1',
        assessment_title: 'Essay assessment',
        participant_id: 'participant-1',
        participant_name: 'Essay Participant',
        participant_code: null,
        status: 'submitted',
        submission_type: 'timeout',
        grading_status: 'pending',
        started_at: null,
        deadline: null,
        submitted_at: '2026-12-04T10:00:00',
        total_duration_seconds: 10,
        total_score: null,
        max_possible_score: 5,
        percentage: null,
        passed: null,
      },
      violation_count: 0,
      integrity_review_status: 'no_issues',
      integrity_events: [],
      correct_count: 0,
      incorrect_count: 0,
      unanswered_count: 0,
      questions: [{
        question_id: 'essay-1',
        display_order: 0,
        question_text: 'Explain your reasoning.',
        question_type: 'essay',
        points: 5,
        reference_answer: 'A reference answer.',
        rubric: 'Award points for explanation.',
        selected_option_id: null,
        selected_option_text: null,
        answer_text: 'My response.',
        is_correct: null,
        answer_key_available: false,
        correct_option_text: null,
        score_earned: null,
        grading_status: 'pending',
        grading_feedback: null,
        graded_by: null,
        graded_at: null,
        time_spent_seconds: 10,
        responded_at: '2026-12-04T10:00:00',
      }],
    }
    vi.mocked(adminAttemptApi.getDetail)
      .mockResolvedValueOnce({ data: pendingDetail } as never)
      .mockResolvedValueOnce({
        data: {
          ...pendingDetail,
          attempt: { ...pendingDetail.attempt, grading_status: 'complete', total_score: 3, percentage: 60, passed: true },
          questions: [{
            ...pendingDetail.questions[0],
            score_earned: 3,
            grading_status: 'graded',
            grading_feedback: 'Good reasoning.',
            graded_by: 'admin-1',
            graded_at: '2026-12-04T10:01:00',
          }],
        },
      } as never)
    vi.mocked(adminAttemptApi.gradeQuestion).mockResolvedValue({} as never)

    render(
      <MemoryRouter initialEntries={['/admin/attempts/attempt-essay']}>
        <Routes>
          <Route path="/admin/attempts/:attemptId" element={<AttemptDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Auto-submitted (deadline)')).toBeInTheDocument()
    expect(await screen.findByText('My response.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Nilai essay 1'), '3')
    await userEvent.type(screen.getByLabelText('Feedback essay 1'), 'Good reasoning.')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan nilai' }))

    await waitFor(() => expect(adminAttemptApi.gradeQuestion).toHaveBeenCalledWith(
      'attempt-essay',
      'essay-1',
      { score: 3, feedback: 'Good reasoning.' },
    ))
    expect(await screen.findByText('Sudah dinilai')).toBeInTheDocument()
    expect(screen.getAllByText('Good reasoning.').length).toBeGreaterThan(0)
  })

  it('shows blank timeout essays as zero and not awaiting manual grading', async () => {
    vi.mocked(adminAttemptApi.getDetail).mockResolvedValue({
      data: {
        attempt: {
          id: 'attempt-blank-essay',
          assessment_id: 'assessment-1',
          assessment_title: 'Essay assessment',
          participant_id: 'participant-1',
          participant_name: 'Blank Essay Participant',
          participant_code: null,
          status: 'submitted',
          submission_type: 'timeout',
          grading_status: 'complete',
          started_at: null,
          deadline: null,
          submitted_at: '2026-12-04T10:00:00',
          total_score: 0,
          max_possible_score: 5,
          percentage: 0,
          passed: false,
        },
        violation_count: 0,
        integrity_review_status: 'no_issues',
        integrity_events: [],
        correct_count: 0,
        incorrect_count: 0,
        unanswered_count: 1,
        questions: [{
          question_id: 'blank-essay-1',
          display_order: 0,
          question_text: 'Explain your reasoning.',
          question_type: 'essay',
          points: 5,
          reference_answer: null,
          rubric: null,
          selected_option_id: null,
          selected_option_text: null,
          answer_text: null,
          is_correct: null,
          answer_key_available: false,
          correct_option_text: null,
          score_earned: 0,
          grading_status: 'not_required',
          grading_feedback: null,
          graded_by: null,
          graded_at: null,
          time_spent_seconds: null,
          responded_at: null,
        }],
      },
    } as never)

    render(
      <MemoryRouter initialEntries={['/admin/attempts/attempt-blank-essay']}>
        <Routes>
          <Route path="/admin/attempts/:attemptId" element={<AttemptDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Tidak perlu dinilai')).toBeInTheDocument()
    expect(screen.getByText('Jawaban kosong diberi nilai 0 otomatis.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nilai essay 1')).not.toBeInTheDocument()
  })
})
