import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryPage } from '../features/categories/CategoryPage'
import { categoryApi } from '../lib/category-api'

vi.mock('../lib/category-api', () => ({
  categoryApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}))

beforeEach(() => {
  vi.mocked(categoryApi.list).mockReset()
  vi.mocked(categoryApi.create).mockReset()
  vi.mocked(categoryApi.update).mockReset()
  vi.mocked(categoryApi.delete).mockReset()
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CategoryPage />
    </QueryClientProvider>,
  )
}

const category = {
  id: '1',
  name: 'Science',
  description: 'Science questions',
  created_at: '2026-11-30T10:00:00Z',
}

describe('Category management', () => {
  it('shows loading and empty states', async () => {
    vi.mocked(categoryApi.list).mockImplementation(() => new Promise(() => undefined))
    const loading = renderPage()
    expect(screen.getByLabelText('Loading categories')).toBeInTheDocument()
    loading.unmount()

    vi.mocked(categoryApi.list).mockResolvedValue({
      data: { data: [], meta: { page: 1, per_page: 20, total: 0 } },
    } as never)
    renderPage()
    expect(await screen.findByText('No categories found')).toBeInTheDocument()
  })

  it('renders category rows and supports edit form population', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({
      data: { data: [category], meta: { page: 1, per_page: 20, total: 1 } },
    } as never)

    renderPage()
    expect(await screen.findByText('Science')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit Science' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Science')
    expect(screen.getByLabelText('Description')).toHaveValue('Science questions')
  })

  it('validates and submits create category', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({
      data: { data: [], meta: { page: 1, per_page: 20, total: 0 } },
    } as never)
    vi.mocked(categoryApi.create).mockResolvedValue({ data: category } as never)

    renderPage()
    await screen.findByText('No categories found')
    await userEvent.click(screen.getByRole('button', { name: 'New category' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create category' }))
    expect(await screen.findByText('Category name is required')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Name'), 'Science')
    await userEvent.type(screen.getByLabelText('Description'), 'Science questions')
    await userEvent.click(screen.getByRole('button', { name: 'Create category' }))

    await waitFor(() => expect(categoryApi.create).toHaveBeenCalledWith({
      name: 'Science',
      description: 'Science questions',
    }))
  })

  it('submits edit category updates', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({
      data: { data: [category], meta: { page: 1, per_page: 20, total: 1 } },
    } as never)
    vi.mocked(categoryApi.update).mockResolvedValue({ data: category } as never)

    renderPage()
    await screen.findByText('Science')
    await userEvent.click(screen.getByRole('button', { name: 'Edit Science' }))
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Mathematics')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(categoryApi.update).toHaveBeenCalledWith('1', {
      name: 'Mathematics',
      description: 'Science questions',
    }))
  })

  it('shows delete confirmation and deletes after confirmation', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({
      data: { data: [category], meta: { page: 1, per_page: 20, total: 1 } },
    } as never)
    vi.mocked(categoryApi.delete).mockResolvedValue({} as never)

    renderPage()
    await screen.findByText('Science')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Science' }))
    expect(screen.getByRole('dialog', { name: 'Delete category?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete category' }))

    await waitFor(() => expect(categoryApi.delete).toHaveBeenCalledWith('1'))
    await waitFor(() => expect(vi.mocked(categoryApi.list).mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it('shows delete conflict inside the dialog and keeps the category', async () => {
    vi.mocked(categoryApi.list).mockResolvedValue({
      data: { data: [category], meta: { page: 1, per_page: 20, total: 1 } },
    } as never)
    vi.mocked(categoryApi.delete).mockRejectedValue(new Error('Category cannot be deleted because questions reference it'))

    renderPage()
    await screen.findByText('Science')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Science' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete category' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Category cannot be deleted')
    expect(screen.getByText('Science')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete category' })).toBeEnabled()
  })

  it('moves from an invalid later page after the last item is deleted', async () => {
    let deleted = false
    vi.mocked(categoryApi.list).mockImplementation((params) => {
      if (params?.page === 2 && !deleted) {
        return Promise.resolve({
          data: { data: [{ ...category, id: '21', name: 'Last Category' }], meta: { page: 2, per_page: 20, total: 21 } },
        } as never)
      }
      if (params?.page === 2 && deleted) {
        return Promise.resolve({
          data: { data: [], meta: { page: 2, per_page: 20, total: 20 } },
        } as never)
      }
      return Promise.resolve({
        data: { data: [{ ...category, id: '1' }], meta: { page: 1, per_page: 20, total: 21 } },
      } as never)
    })
    vi.mocked(categoryApi.delete).mockImplementation(async () => {
      deleted = true
      return {} as never
    })

    renderPage()
    await screen.findByText('Science')
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Last Category')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Last Category' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete category' }))

    await waitFor(() => {
      expect(categoryApi.list).toHaveBeenCalledWith({ page: 1, per_page: 20, search: undefined })
    })
  })

  it('shows error state and allows retry', async () => {
    vi.mocked(categoryApi.list)
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({
        data: { data: [], meta: { page: 1, per_page: 20, total: 0 } },
      } as never)

    renderPage()
    expect(await screen.findByText('Unable to load categories')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No categories found')).toBeInTheDocument()
  })
})
