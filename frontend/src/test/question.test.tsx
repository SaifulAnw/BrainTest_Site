import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QuestionPage } from '../features/questions/QuestionPage'
import { questionApi } from '../lib/question-api'
import { categoryApi } from '../lib/category-api'

vi.mock('../lib/question-api', () => ({
  questionApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}))
vi.mock('../lib/category-api', () => ({
  categoryApi: { list: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><QuestionPage /></QueryClientProvider>)
}

const question = {
  id: 'q1',
  question_text: 'What is H2O?',
  question_type: 'multiple_choice' as const,
  description: null,
  image_url: null,
  category_id: 'c1',
  difficulty: 'easy' as const,
  points: 2,
  explanation: 'Water',
  reference_answer: null,
  rubric: null,
  is_active: true,
  is_deleted: false,
  created_at: '2026-11-30T10:00:00Z',
  updated_at: '2026-11-30T10:00:00Z',
  options: [
    { id: 'o1', question_id: 'q1', option_text: 'Water', is_correct: true, display_order: 0 },
    { id: 'o2', question_id: 'q1', option_text: 'Hydrogen', is_correct: false, display_order: 1 },
  ],
}

describe('Question Bank', () => {
  it('renders question list and preview', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [{ id: 'c1', name: 'Science', description: null, created_at: '' }], meta: { page: 1, per_page: 100, total: 1 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [question], meta: { page: 1, per_page: 20, total: 1 } } } as never)

    renderPage()
    expect(await screen.findByText('What is H2O?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Preview What is H2O?' }))
    expect(screen.getByRole('dialog', { name: 'Question preview' })).toBeInTheDocument()
  })

  it('validates and creates a question', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [{ id: 'c1', name: 'Science', description: null, created_at: '' }], meta: { page: 1, per_page: 100, total: 1 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 20, total: 0 } } } as never)
    vi.mocked(questionApi.create).mockResolvedValue({ data: question } as never)

    renderPage()
    await screen.findByText('No questions found')
    await userEvent.click(screen.getByRole('button', { name: 'New question' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create question' }))
    expect(await screen.findByText('Question text is required')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Question text'), 'What is H2O?')
    await userEvent.type(screen.getByLabelText('Option 1'), 'Water')
    await userEvent.type(screen.getByLabelText('Option 2'), 'Hydrogen')
    await userEvent.clear(screen.getByLabelText('Points'))
    await userEvent.type(screen.getByLabelText('Points'), '25')
    await userEvent.click(screen.getByRole('button', { name: 'Create question' }))

    await waitFor(() => expect(questionApi.create).toHaveBeenCalled())
    const createPayload = vi.mocked(questionApi.create).mock.calls[0][0]
    expect(createPayload.points).toBe(25)
    expect(typeof createPayload.points).toBe('number')
  })

  it('rejects an empty points value', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 100, total: 0 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 20, total: 0 } } } as never)

    renderPage()
    await screen.findByText('No questions found')
    await userEvent.click(screen.getByRole('button', { name: 'New question' }))
    await userEvent.type(screen.getByLabelText('Question text'), 'What is H2O?')
    await userEvent.type(screen.getByLabelText('Option 1'), 'Water')
    await userEvent.type(screen.getByLabelText('Option 2'), 'Hydrogen')
    await userEvent.clear(screen.getByLabelText('Points'))
    await userEvent.click(screen.getByRole('button', { name: 'Create question' }))

    expect(await screen.findByText('Points must be a valid number')).toBeInTheDocument()
    expect(questionApi.create).not.toHaveBeenCalled()
  })

  it('creates essay questions without options and includes manual-grading guidance', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 100, total: 0 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 20, total: 0 } } } as never)
    vi.mocked(questionApi.create).mockResolvedValue({ data: question } as never)

    renderPage()
    await screen.findByText('No questions found')
    await userEvent.click(screen.getByRole('button', { name: 'New question' }))
    await userEvent.type(screen.getByLabelText('Question text'), 'Explain the water cycle.')
    await userEvent.selectOptions(screen.getByLabelText('Question type'), 'essay')
    await userEvent.type(screen.getByLabelText('Reference answer (Admin only)'), 'Water evaporates, condenses, and precipitates.')
    await userEvent.type(screen.getByLabelText('Grading rubric (Admin only)'), 'Award points for each stage.')
    await userEvent.clear(screen.getByLabelText('Points'))
    await userEvent.type(screen.getByLabelText('Points'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Create question' }))

    await waitFor(() => expect(questionApi.create).toHaveBeenCalled())
    const createPayload = vi.mocked(questionApi.create).mock.calls[0][0]
    expect(createPayload.question_type).toBe('essay')
    expect(createPayload.options).toEqual([])
    expect(createPayload.points).toBe(5)
    expect(createPayload.reference_answer).toContain('evaporates')
    expect(createPayload.rubric).toContain('each stage')
  })

  it('supports option addition and removal', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 100, total: 0 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 20, total: 0 } } } as never)

    renderPage()
    await screen.findByText('No questions found')
    await userEvent.click(screen.getByRole('button', { name: 'New question' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add option' }))
    expect(screen.getByLabelText('Option 3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remove option 3' }))
    expect(screen.queryByLabelText('Option 3')).not.toBeInTheDocument()
  })

  it('shows loading and empty states', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 100, total: 0 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 20, total: 0 } } } as never)
    renderPage()
    expect(await screen.findByText('No questions found')).toBeInTheDocument()
  })

  it('shows delete confirmation and submits deletion', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({ data: { data: [], meta: { page: 1, per_page: 100, total: 0 } } } as never)
    vi.mocked(questionApi.list).mockResolvedValue({ data: { data: [question], meta: { page: 1, per_page: 20, total: 1 } } } as never)
    vi.mocked(questionApi.delete).mockResolvedValue({} as never)

    renderPage()
    await screen.findByText('What is H2O?')
    await userEvent.click(screen.getByRole('button', { name: 'Delete What is H2O?' }))
    expect(screen.getByRole('dialog', { name: 'Delete question?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete question' }))
    await waitFor(() => expect(questionApi.delete).toHaveBeenCalledWith('q1'))
  })
})
