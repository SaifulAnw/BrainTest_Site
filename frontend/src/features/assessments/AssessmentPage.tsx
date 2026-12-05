import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getApiErrorMessage } from '../../lib/api'
import { assessmentApi } from '../../lib/assessment-api'
import type { Assessment, AssessmentListResponse, AssessmentStatus } from '../../types/assessment'

const statusStyles: Record<AssessmentStatus, string> = {
  draft: 'border-slate-200 bg-slate-100 text-slate-700',
  published: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  archived: 'border-amber-200 bg-amber-50 text-amber-700',
}

export function AssessmentPage() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<AssessmentStatus | ''>('')
  const [deleteAssessment, setDeleteAssessment] = useState<Assessment | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const query = useQuery({
    queryKey: ['assessments', { page, search, status }],
    queryFn: () => assessmentApi.list({
      page,
      per_page: 20,
      search: search || undefined,
      status: status || undefined,
    }).then((response) => response.data),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => assessmentApi.delete(id),
    onSuccess: async () => {
      setDeleteAssessment(null)
      setDeleteError(null)
      setFeedback({ type: 'success', message: 'Assessment deleted.' })
      await queryClient.invalidateQueries({ queryKey: ['assessments'] })
      const data = queryClient.getQueryData<AssessmentListResponse>(['assessments', { page, search, status }])
      if (data) {
        const lastPage = Math.max(1, Math.ceil(data.meta.total / data.meta.per_page))
        if (page > lastPage) setPage(lastPage)
      }
    },
    onError: (error) => {
      setDeleteError(getApiErrorMessage(error, 'This assessment cannot be deleted.'))
    },
  })

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.meta.total / query.data.meta.per_page)) : 1

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-950">Assessments</h2>
          <p className="mt-1 text-sm text-slate-500">Create and manage assessment configurations.</p>
        </div>
        <Link to="/admin/assessments/new" className="inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800">
          <Plus className="mr-2 h-4 w-4" /> New assessment
        </Link>
      </div>

      {feedback && (
        <div role="status" className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          <span>{feedback.message}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setFeedback(null)} className="rounded p-1"><X className="h-4 w-4" /></button>
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row">
        <form onSubmit={handleSearch} className="flex max-w-md flex-1 gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input aria-label="Search assessments" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} className="h-10 w-full rounded-md border border-slate-300 pl-9 pr-3 text-sm" placeholder="Search assessments" />
          </div>
          <button type="submit" className="h-10 rounded-md border border-slate-300 px-3 text-sm">Search</button>
        </form>
        <select aria-label="Assessment status filter" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value as AssessmentStatus | '') }} className="h-10 rounded-md border border-slate-300 px-3 text-sm">
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {query.isLoading ? (
        <div aria-label="Loading assessments" className="space-y-2">{[0, 1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />)}</div>
      ) : query.isError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-white p-6">
          <p className="font-medium text-slate-900">Unable to load assessments</p>
          <p className="mt-1 text-sm text-slate-500">{getApiErrorMessage(query.error)}</p>
          <button type="button" onClick={() => query.refetch()} className="mt-4 inline-flex h-9 items-center rounded-md border border-slate-300 px-3 text-sm"><RefreshCw className="mr-2 h-4 w-4" />Retry</button>
        </div>
      ) : !query.data ? null : query.data.data.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="font-medium text-slate-900">No assessments found</p>
          <p className="mt-1 text-sm text-slate-500">Create an assessment or adjust your search and filters.</p>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white"><div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Assessment</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Duration</th><th className="px-5 py-3">Updated</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {query.data.data.map((assessment) => (
                  <tr key={assessment.id}>
                    <td className="max-w-lg px-5 py-4"><Link to={`/admin/assessments/${assessment.id}`} className="font-medium text-slate-900 hover:underline">{assessment.title}</Link>{assessment.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{assessment.description}</p>}</td>
                    <td className="px-5 py-4"><span className={`inline-flex rounded border px-2 py-1 text-xs font-medium capitalize ${statusStyles[assessment.status]}`}>{assessment.status}</span></td>
                    <td className="px-5 py-4 text-slate-600">{assessment.duration_seconds ? `${Math.floor(assessment.duration_seconds / 60)} min` : 'Not set'}</td>
                    <td className="px-5 py-4 text-slate-500">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(assessment.updated_at))}</td>
                    <td className="px-5 py-4"><div className="flex justify-end gap-1">
                      <Link aria-label={`View ${assessment.title}`} to={`/admin/assessments/${assessment.id}`} className="rounded p-2 text-slate-500 hover:bg-slate-100"><Eye className="h-4 w-4" /></Link>
                      {assessment.status !== 'archived' && <Link aria-label={`Edit ${assessment.title}`} to={`/admin/assessments/${assessment.id}/edit`} className="rounded p-2 text-slate-500 hover:bg-slate-100"><Pencil className="h-4 w-4" /></Link>}
                      {assessment.status === 'draft' && <button type="button" aria-label={`Delete ${assessment.title}`} onClick={() => { setDeleteError(null); setDeleteAssessment(assessment) }} className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div></div>
          <div className="flex items-center justify-between text-sm text-slate-600"><span>Page {query.data.meta.page} of {totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="h-9 rounded-md border px-3 disabled:opacity-40">Previous</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} className="h-9 rounded-md border px-3 disabled:opacity-40">Next</button></div></div>
        </>
      )}

      {deleteAssessment && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="delete-assessment-title" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 id="delete-assessment-title" className="text-lg font-semibold text-slate-950">Delete assessment?</h3>
            <p className="mt-2 text-sm text-slate-500">“{deleteAssessment.title}” will be removed from the assessment list.</p>
            {deleteError && <div role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{deleteError}</div>}
            <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={deleteMutation.isPending} onClick={() => setDeleteAssessment(null)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deleteAssessment.id)} className="h-9 rounded-md bg-red-600 px-3 text-sm font-medium text-white disabled:opacity-60">{deleteMutation.isPending ? 'Deleting...' : 'Delete assessment'}</button></div>
          </div>
        </div>
      )}
    </div>
  )
}
