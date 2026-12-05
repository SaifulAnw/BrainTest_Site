import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { getApiErrorMessage } from '../../lib/api'
import { categoryApi } from '../../lib/category-api'
import type { Category, CategoryListResponse } from '../../types/category'

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(255, 'Category name is too long'),
  description: z.string().max(2000, 'Description is too long').optional().or(z.literal('')),
})

type CategoryFormValues = z.infer<typeof categorySchema>

export function CategoryPage() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [formCategory, setFormCategory] = useState<Category | null | undefined>(undefined)
  const [deleteCategory, setDeleteCategory] = useState<Category | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['categories', { page, search }],
    queryFn: () => categoryApi.list({ page, per_page: 20, search: search || undefined }).then((response) => response.data),
  })

  const createMutation = useMutation({
    mutationFn: (values: CategoryFormValues) => categoryApi.create({
      name: values.name,
      description: values.description || null,
    }),
    onSuccess: async () => {
      setFormCategory(undefined)
      setFeedback({ type: 'success', message: 'Category created.' })
      await queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error) }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: CategoryFormValues }) => categoryApi.update(id, {
      name: values.name,
      description: values.description || null,
    }),
    onSuccess: async () => {
      setFormCategory(undefined)
      setFeedback({ type: 'success', message: 'Category updated.' })
      await queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (error) => setFeedback({ type: 'error', message: getApiErrorMessage(error) }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => categoryApi.delete(id),
    onSuccess: async () => {
      setDeleteCategory(null)
      setDeleteError(null)
      setFeedback({ type: 'success', message: 'Category deleted.' })
      await queryClient.invalidateQueries({ queryKey: ['categories'] })
      const data = queryClient.getQueryData<CategoryListResponse>(['categories', { page, search }])
      if (data) {
        const lastPage = Math.max(1, Math.ceil(data.meta.total / data.meta.per_page))
        if (page > lastPage) setPage(lastPage)
      }
    },
    onError: (error) => {
      setDeleteError(getApiErrorMessage(error, 'Category cannot be deleted because questions reference it.'))
    },
  })

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const isMutating = createMutation.isPending || updateMutation.isPending
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.meta.total / query.data.meta.per_page)) : 1

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-950">Categories</h2>
          <p className="mt-1 text-sm text-slate-500">Organize questions into reusable categories.</p>
        </div>
        <button
          type="button"
          onClick={() => setFormCategory(null)}
          className="inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
        >
          <Plus className="mr-2 h-4 w-4" /> New category
        </button>
      </div>

      {feedback && (
        <div role="status" className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          <span>{feedback.message}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setFeedback(null)} className="rounded p-1 hover:bg-black/5"><X className="h-4 w-4" /></button>
        </div>
      )}

      <form onSubmit={submitSearch} className="flex max-w-md gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            aria-label="Search categories"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            className="h-10 w-full rounded-md border border-slate-300 pl-9 pr-3 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
            placeholder="Search categories"
          />
        </div>
        <button type="submit" className="h-10 rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Search</button>
      </form>

      {query.isLoading ? (
        <div aria-label="Loading categories" className="space-y-2">
          {[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />)}
        </div>
      ) : query.isError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-white p-6">
          <p className="font-medium text-slate-900">Unable to load categories</p>
          <p className="mt-1 text-sm text-slate-500">{getApiErrorMessage(query.error)}</p>
          <button type="button" onClick={() => query.refetch()} className="mt-4 inline-flex h-9 items-center rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <RefreshCw className="mr-2 h-4 w-4" /> Retry
          </button>
        </div>
      ) : !query.data ? (
        null
      ) : query.data.data.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="font-medium text-slate-900">No categories found</p>
          <p className="mt-1 text-sm text-slate-500">Create a category to use it with future question records.</p>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-5 py-3">Name</th><th className="px-5 py-3">Description</th><th className="px-5 py-3">Created</th><th className="px-5 py-3 text-right">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {query.data.data.map((category) => (
                    <tr key={category.id}>
                      <td className="px-5 py-4 font-medium text-slate-900">{category.name}</td>
                      <td className="max-w-md px-5 py-4 text-slate-500">{category.description || '—'}</td>
                      <td className="px-5 py-4 text-slate-500">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(category.created_at))}</td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-1">
                          <button type="button" aria-label={`Edit ${category.name}`} onClick={() => setFormCategory(category)} className="rounded p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><Pencil className="h-4 w-4" /></button>
                          <button type="button" aria-label={`Delete ${category.name}`} onClick={() => {
                            setDeleteError(null)
                            setDeleteCategory(category)
                          }} className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>Page {query.data.meta.page} of {totalPages}</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="h-9 rounded-md border border-slate-300 px-3 disabled:opacity-40">Previous</button>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} className="h-9 rounded-md border border-slate-300 px-3 disabled:opacity-40">Next</button>
            </div>
          </div>
        </>
      )}

      {formCategory !== undefined && (
        <CategoryFormDialog
          category={formCategory}
          isPending={isMutating}
          onClose={() => setFormCategory(undefined)}
          onSubmit={(values) => formCategory
            ? updateMutation.mutate({ id: formCategory.id, values })
            : createMutation.mutate(values)}
        />
      )}

      {deleteCategory && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="delete-category-title" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 id="delete-category-title" className="text-lg font-semibold text-slate-950">Delete category?</h3>
            <p className="mt-2 text-sm text-slate-500">“{deleteCategory.name}” will be permanently removed only if no questions reference it.</p>
            {deleteError && (
              <div role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                {deleteError}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" disabled={deleteMutation.isPending} onClick={() => setDeleteCategory(null)} className="h-9 rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700 disabled:opacity-60">Cancel</button>
              <button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deleteCategory.id)} className="h-9 rounded-md bg-red-600 px-3 text-sm font-medium text-white disabled:opacity-60">
                {deleteMutation.isPending ? 'Deleting...' : 'Delete category'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function CategoryFormDialog({
  category,
  isPending,
  onClose,
  onSubmit,
}: {
  category: Category | null
  isPending: boolean
  onClose: () => void
  onSubmit: (values: CategoryFormValues) => void
}) {
  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: category?.name ?? '',
      description: category?.description ?? '',
    },
  })

  return (
    <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
      <div role="dialog" aria-modal="true" aria-labelledby="category-form-title" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 id="category-form-title" className="text-lg font-semibold text-slate-950">{category ? 'Edit category' : 'Create category'}</h3>
          <button type="button" aria-label="Close category form" onClick={onClose} className="rounded p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="category-name" className="mb-1.5 block text-sm font-medium text-slate-700">Name</label>
            <input id="category-name" className="h-10 w-full rounded-md border border-slate-300 px-3 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200" {...form.register('name')} />
            {form.formState.errors.name && <p className="mt-1.5 text-sm text-red-600">{form.formState.errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="category-description" className="mb-1.5 block text-sm font-medium text-slate-700">Description</label>
            <textarea id="category-description" rows={4} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200" {...form.register('description')} />
            {form.formState.errors.description && <p className="mt-1.5 text-sm text-red-600">{form.formState.errors.description.message}</p>}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="h-9 rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700">Cancel</button>
            <button type="submit" disabled={isPending} className="h-9 rounded-md bg-slate-900 px-3 text-sm font-medium text-white disabled:opacity-60">{isPending ? 'Saving...' : category ? 'Save changes' : 'Create category'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
