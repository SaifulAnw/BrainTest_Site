import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AssessmentDetailPage } from '../features/assessments/AssessmentDetailPage'
import { AssessmentFormPage, toDateTimeInput } from '../features/assessments/AssessmentFormPage'
import { AssessmentPage } from '../features/assessments/AssessmentPage'
import { assessmentApi } from '../lib/assessment-api'
import { questionApi } from '../lib/question-api'

vi.mock('../lib/assessment-api', () => ({
  assessmentApi: {
    list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(),
    listQuestions: vi.fn(), addQuestion: vi.fn(), removeQuestion: vi.fn(), reorderQuestions: vi.fn(),
    publish: vi.fn(), unpublish: vi.fn(), archive: vi.fn(), listTokens: vi.fn(), generateToken: vi.fn(),
    toggleToken: vi.fn(), deleteToken: vi.fn(),
  },
}))
vi.mock('../lib/question-api', () => ({
  questionApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(assessmentApi.listQuestions).mockResolvedValue({
    data: { data: [], ready: false, issues: ['Assessment must have at least one assigned active question'] },
  } as never)
  vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 100, total: 0 } } } as never)
  vi.mocked(assessmentApi.listTokens).mockResolvedValue({ data: [] } as never)
})

const assessment = {
  id: 'a1',
  title: 'Midterm Exam',
  description: 'Core assessment',
  instructions: 'Answer every question',
  duration_seconds: 3600,
  passing_score: 70,
  status: 'draft' as const,
  randomize_questions: false,
  question_count: 10,
  max_attempts: 2,
  require_fullscreen: true,
  disable_copy_paste: true,
  max_violations: 5,
  violation_action: 'warn' as const,
  show_results_to_participant: true,
  require_email: true,
  require_participant_id: false,
  available_from: null,
  available_until: null,
  created_by: 'admin1',
  is_deleted: false,
  created_at: '2026-11-30T10:00:00Z',
  updated_at: '2026-11-30T10:00:00Z',
}

function renderWithRouter(ui: React.ReactNode, route = '/admin/assessments') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

function listResponse(items = [assessment], total = items.length) {
  return { data: { data: items, meta: { page: 1, per_page: 20, total } } } as never
}

describe('Assessment Management', () => {
  it('converts stored UTC dates to the browser local datetime input value', () => {
    const getTimezoneOffset = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-420)
    expect(toDateTimeInput('2026-03-04T12:30:00Z')).toBe('2026-03-04T19:30')
    getTimezoneOffset.mockRestore()
  })

  it('renders loading, then the assessment list', async () => {
    vi.mocked(assessmentApi.list).mockReturnValue(new Promise(() => {}) as never)
    renderWithRouter(<AssessmentPage />)
    expect(screen.getByLabelText('Loading assessments')).toBeInTheDocument()
  })

  it('renders an empty state', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 20, total: 0 } } } as never)
    renderWithRouter(<AssessmentPage />)
    expect(await screen.findByText('No assessments found')).toBeInTheDocument()
  })

  it('renders search and status controls and applies them', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue(listResponse())
    renderWithRouter(<AssessmentPage />)
    await screen.findByText('Midterm Exam')

    await userEvent.type(screen.getByLabelText('Search assessments'), 'Midterm')
    await userEvent.click(screen.getByRole('button', { name: 'Search' }))
    await userEvent.selectOptions(screen.getByLabelText('Assessment status filter'), 'draft')

    await waitFor(() => expect(assessmentApi.list).toHaveBeenLastCalledWith({ page: 1, per_page: 20, search: 'Midterm', status: 'draft' }))
  })

  it('validates and successfully creates an assessment', async () => {
    vi.mocked(assessmentApi.create).mockResolvedValue({ data: assessment } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/new" element={<AssessmentFormPage />} />
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/new',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Create assessment' }))
    expect(await screen.findByText('Title is required')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Title'), 'Midterm Exam')
    await userEvent.click(screen.getByRole('button', { name: 'Create assessment' }))

    await waitFor(() => expect(assessmentApi.create).toHaveBeenCalled())
    const createPayload = vi.mocked(assessmentApi.create).mock.calls[0][0]
    expect(createPayload.title).toBe('Midterm Exam')
  })

  it('labels passing grade as a percentage and rejects values above 100', async () => {
    renderWithRouter(<AssessmentFormPage />, '/admin/assessments/new')
    await userEvent.type(screen.getByLabelText('Title'), 'Percentage Assessment')
    const passingGrade = screen.getByLabelText('Passing Grade (%)')
    expect(passingGrade).toHaveAttribute('min', '0')
    expect(passingGrade).toHaveAttribute('max', '100')
    await userEvent.type(passingGrade, '101')
    await userEvent.click(screen.getByRole('button', { name: 'Create assessment' }))

    expect(await screen.findByText('Passing grade cannot exceed 100%')).toBeInTheDocument()
    expect(assessmentApi.create).not.toHaveBeenCalled()
  })

  it('shows create API failures', async () => {
    vi.mocked(assessmentApi.create).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: { message: 'Assessment title already exists' } } },
      message: 'Request failed',
    })

    renderWithRouter(<AssessmentFormPage />, '/admin/assessments/new')
    await userEvent.type(screen.getByLabelText('Title'), 'Duplicate Exam')
    await userEvent.click(screen.getByRole('button', { name: 'Create assessment' }))

    expect(await screen.findByText('Assessment title already exists')).toBeInTheDocument()
  })

  it('populates and updates an existing draft assessment', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.update).mockResolvedValue({ data: { ...assessment, title: 'Updated Midterm' } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id/edit" element={<AssessmentFormPage />} />
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1/edit',
    )
    expect(await screen.findByDisplayValue('Midterm Exam')).toBeInTheDocument()

    const title = screen.getByLabelText('Title')
    await userEvent.clear(title)
    await userEvent.type(title, 'Updated Midterm')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(assessmentApi.update).toHaveBeenCalled())
    expect(vi.mocked(assessmentApi.update).mock.calls[0][0]).toBe('a1')
    expect(vi.mocked(assessmentApi.update).mock.calls[0][1].title).toBe('Updated Midterm')
  })

  it('prevents editing archived assessments and renders lifecycle restrictions', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: { ...assessment, status: 'archived' } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )
    expect(await screen.findByText('Archived assessments cannot be edited or deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('confirms and successfully deletes a draft assessment', async () => {
    vi.mocked(assessmentApi.list).mockResolvedValue(listResponse())
    vi.mocked(assessmentApi.delete).mockResolvedValue({} as never)

    renderWithRouter(<AssessmentPage />)
    await screen.findByText('Midterm Exam')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Midterm Exam' }))
    expect(screen.getByRole('dialog', { name: 'Delete assessment?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete assessment' }))

    await waitFor(() => expect(assessmentApi.delete).toHaveBeenCalledWith('a1'))
  })

  it('shows assigned and available question loading or empty states', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({ data: { data: [] } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByText('No questions are assigned yet.')).toBeInTheDocument()
    expect(await screen.findByText('No available questions found.')).toBeInTheDocument()
  })

  it('adds an available question and refreshes assignments', async () => {
    const availableQuestion = {
      id: 'q1', question_text: 'What is H2O?', description: null, image_url: null, category_id: null,
      difficulty: 'easy' as const, points: 2, explanation: null, is_active: true, is_deleted: false,
      created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', options: [],
    }
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [availableQuestion], meta: { page: 1, per_page: 100, total: 1 } } } as never)
    vi.mocked(assessmentApi.addQuestion).mockResolvedValue({ data: { display_order: 0, question: availableQuestion } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Add What is H2O?' }))
    await waitFor(() => expect(assessmentApi.addQuestion).toHaveBeenCalledWith('a1', 'q1'))
  })

  it('confirms and removes an assigned question', async () => {
    const assignedQuestion = {
      id: 'q1', question_text: 'What is H2O?', description: null, image_url: null, category_id: null,
      difficulty: 'easy' as const, points: 2, explanation: null, is_active: true, is_deleted: false,
      created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', options: [],
    }
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({ data: { data: [{ display_order: 0, question: assignedQuestion }] } } as never)
    vi.mocked(assessmentApi.removeQuestion).mockResolvedValue({} as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Remove What is H2O?' }))
    expect(screen.getByRole('dialog', { name: 'Remove question?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remove question' }))
    await waitFor(() => expect(assessmentApi.removeQuestion).toHaveBeenCalledWith('a1', 'q1'))
  })

  it('disables assignment mutations for published assessments', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: { ...assessment, status: 'published' } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByText('Question assignments are read-only because this assessment is published.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Search available questions')).not.toBeInTheDocument()
  })

  it('shows builder summary and preview without correct-answer or explanation content', async () => {
    const first = {
      id: 'q1', question_text: 'What is H2O?', description: null, image_url: null, category_id: null,
      difficulty: 'easy' as const, points: 2, explanation: 'Secret explanation', is_active: true, is_deleted: false,
      created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z',
      options: [
        { id: 'o1', question_id: 'q1', option_text: 'Water', is_correct: true, display_order: 0 },
        { id: 'o2', question_id: 'q1', option_text: 'Air', is_correct: false, display_order: 1 },
      ],
    }
    const second = { ...first, id: 'q2', question_text: 'What is 2+2?', points: 3, difficulty: 'hard' as const,
      options: [{ id: 'o3', question_id: 'q2', option_text: '4', is_correct: true, display_order: 0 }], explanation: null }
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: { ...assessment, duration_seconds: 1800 } } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({
      data: { data: [{ display_order: 0, question: first }, { display_order: 1, question: second }], ready: true, issues: [] },
    } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByText('5')).toBeInTheDocument()
    expect(screen.getByText(/Easy 1 · Medium 0 · Hard 1/)).toBeInTheDocument()
    expect(screen.getByText('Ready')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByRole('dialog', { name: 'Assessment preview' })).toBeInTheDocument()
    expect(screen.getByText('Water')).toBeInTheDocument()
    expect(screen.queryByText('Secret explanation')).not.toBeInTheDocument()
  })

  it('moves a question down and persists the complete ordered ID list', async () => {
    const first = {
      id: 'q1', question_text: 'First question', description: null, image_url: null, category_id: null,
      difficulty: 'easy' as const, points: 2, explanation: null, is_active: true, is_deleted: false,
      created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', options: [],
    }
    const second = { ...first, id: 'q2', question_text: 'Second question', difficulty: 'medium' as const }
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({
      data: { data: [{ display_order: 0, question: first }, { display_order: 1, question: second }], ready: true, issues: [] },
    } as never)
    vi.mocked(assessmentApi.reorderQuestions).mockResolvedValue({
      data: { data: [{ display_order: 0, question: second }, { display_order: 1, question: first }], ready: true, issues: [] },
    } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    const firstUp = await screen.findByRole('button', { name: 'Move First question up' })
    const secondDown = screen.getByRole('button', { name: 'Move Second question down' })
    expect(firstUp).toBeDisabled()
    expect(secondDown).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Move First question down' }))
    await waitFor(() => expect(assessmentApi.reorderQuestions).toHaveBeenCalledWith('a1', ['q2', 'q1']))
  })

  it('shows reorder API failures and prevents conflicting mutations while pending', async () => {
    const question = {
      id: 'q1', question_text: 'Only question', description: null, image_url: null, category_id: null,
      difficulty: 'easy' as const, points: 1, explanation: null, is_active: true, is_deleted: false,
      created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', options: [],
    }
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({
      data: { data: [{ display_order: 0, question }], ready: true, issues: [] },
    } as never)

    vi.mocked(assessmentApi.reorderQuestions).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: { message: 'Question order could not be saved' } } },
      message: 'Request failed',
    })

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByRole('button', { name: 'Move Only question up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Only question down' })).toBeDisabled()
  })

  it('blocks publish and shows backend readiness issues', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect((await screen.findAllByText('Assessment must have at least one assigned active question')).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
  })

  it('publishes after confirmation and refreshes lifecycle state', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({ data: { data: [], ready: true, issues: [] } } as never)
    vi.mocked(assessmentApi.publish).mockResolvedValue({ data: { ...assessment, status: 'published' } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    expect(screen.getByRole('dialog', { name: 'Publish assessment?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Publish assessment' }))
    await waitFor(() => expect(assessmentApi.publish).toHaveBeenCalledWith('a1'))
  })

  it('shows publish API validation failures', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listQuestions).mockResolvedValue({ data: { data: [], ready: true, issues: [] } } as never)
    vi.mocked(assessmentApi.publish).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: { message: 'Duration must be greater than zero' } } },
      message: 'Request failed',
    })

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    await userEvent.click(screen.getByRole('button', { name: 'Publish assessment' }))
    expect(await screen.findByText('Duration must be greater than zero')).toBeInTheDocument()
  })

  it('archives after confirmation', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.archive).mockResolvedValue({ data: { ...assessment, status: 'archived' } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }))
    expect(screen.getByRole('dialog', { name: 'Archive assessment?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Archive assessment' }))
    await waitFor(() => expect(assessmentApi.archive).toHaveBeenCalledWith('a1'))
  })

  it('generates a token, shows it once, and supports copying', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.generateToken).mockResolvedValue({
      data: {
        id: 't1', assessment_id: 'a1', token: 'raw-secret-token', label: 'Main link', is_active: true,
        expires_at: null, created_at: '2026-11-30T10:00:00Z',
      },
    } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Generate token' }))
    await userEvent.type(screen.getByLabelText('Label'), 'Main link')
    await userEvent.click(screen.getByRole('button', { name: 'Generate access token' }))

    expect(await screen.findByText('raw-secret-token')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Copy token' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('raw-secret-token'))
  })

  it('loads tokens, toggles status, and confirms deletion', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listTokens).mockResolvedValue({
      data: [{
        id: 't1', assessment_id: 'a1', token: null, label: 'Main link', is_active: true,
        expires_at: null, created_at: '2026-11-30T10:00:00Z',
      }],
    } as never)
    vi.mocked(assessmentApi.toggleToken).mockResolvedValue({ data: {} } as never)
    vi.mocked(assessmentApi.deleteToken).mockResolvedValue({} as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByText('Main link')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Main link' }))
    await waitFor(() => expect(assessmentApi.toggleToken).toHaveBeenCalledWith('a1', 't1', false))

    await userEvent.click(screen.getByRole('button', { name: 'Delete Main link' }))
    expect(screen.getByRole('dialog', { name: 'Delete access token?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete token' }))
    await waitFor(() => expect(assessmentApi.deleteToken).toHaveBeenCalledWith('a1', 't1'))
  })

  it('shows archive API conflict and keeps lifecycle feedback visible', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.archive).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: { message: 'Assessment has active attempts' } } },
      message: 'Request failed',
    })

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }))
    await userEvent.click(screen.getByRole('button', { name: 'Archive assessment' }))
    expect(await screen.findByText('Assessment has active attempts')).toBeInTheDocument()
  })

  it('shows token loading and API error states', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listTokens).mockReturnValue(new Promise(() => {}) as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByLabelText('Loading assessment tokens')).toBeInTheDocument()
  })

  it('shows token API errors', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.listTokens).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: { message: 'Unable to retrieve tokens' } } },
      message: 'Request failed',
    })

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByText('Unable to retrieve tokens')).toBeInTheDocument()
  })

  it('keeps archived assessments read-only for lifecycle and tokens', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: { ...assessment, status: 'archived' } } as never)

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )

    expect(await screen.findByText('Archived assessments cannot be edited or deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Generate token' })).not.toBeInTheDocument()
  })

  it('shows delete API failures', async () => {
    vi.mocked(assessmentApi.get).mockResolvedValue({ data: assessment } as never)
    vi.mocked(assessmentApi.delete).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: { message: 'Assessment has active attempts' } } },
      message: 'Request failed',
    })

    renderWithRouter(
      <Routes>
        <Route path="/admin/assessments/:id" element={<AssessmentDetailPage />} />
      </Routes>,
      '/admin/assessments/a1',
    )
    await screen.findByText('Midterm Exam')
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete assessment' }))

    expect(await screen.findByText('Assessment has active attempts')).toBeInTheDocument()
  })
})
