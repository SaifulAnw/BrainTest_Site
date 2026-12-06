import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getApiErrorMessage } from '../../lib/api'
import { assessmentApi } from '../../lib/assessment-api'
import { AssessmentQuestionAssignment } from './AssessmentQuestionAssignment'
import { AssessmentLifecycleTokenPanel } from './AssessmentLifecycleTokenPanel'

export function AssessmentDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [showDelete, setShowDelete] = useState(false)

  const query = useQuery({
    queryKey: ['assessment', id],
    queryFn: () => assessmentApi.get(id!).then((response) => response.data),
    enabled: Boolean(id),
  })

  const deleteMutation = useMutation({
    mutationFn: () => assessmentApi.delete(id!),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['assessments'] })
      await queryClient.removeQueries({ queryKey: ['assessment', id] })
      navigate('/admin/assessments')
    },
    onError: (error) => setDeleteError(getApiErrorMessage(error, 'This assessment cannot be deleted.')),
  })

  if (query.isLoading) return <div aria-label="Loading assessment" className="h-40 animate-pulse rounded-lg border border-slate-200 bg-slate-100" />
  if (query.isError) return (
    <div role="alert" className="rounded-lg border border-red-200 bg-white p-6">
      <p className="font-medium">Unable to load assessment</p>
      <p className="mt-1 text-sm text-slate-500">{getApiErrorMessage(query.error)}</p>
      <button type="button" onClick={() => query.refetch()} className="mt-4 h-9 rounded-md border px-3 text-sm">Retry</button>
    </div>
  )
  if (!query.data) return null

  const assessment = query.data
  const canEdit = assessment.status !== 'archived'
  const canDelete = assessment.status === 'draft'

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link to="/admin/assessments" className="mb-3 inline-flex items-center text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="mr-1 h-4 w-4" />All assessments</Link>
          <h2 className="text-xl font-semibold text-slate-950">{assessment.title}</h2>
          <p className="mt-1 text-sm text-slate-500">{assessment.description || 'No description'}</p>
        </div>
        <div className="flex gap-2">
          {canEdit && <Link to={`/admin/assessments/${assessment.id}/edit`} className="inline-flex h-9 items-center rounded-md border px-3 text-sm"><Pencil className="mr-2 h-4 w-4" />Edit</Link>}
          {canDelete && <button type="button" onClick={() => { setDeleteError(null); setShowDelete(true) }} className="inline-flex h-9 items-center rounded-md border border-red-200 px-3 text-sm text-red-700"><Trash2 className="mr-2 h-4 w-4" />Delete</button>}
        </div>
      </div>

      {assessment.status === 'archived' && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Archived assessments cannot be edited or deleted.</div>}
      {assessment.status === 'published' && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Published assessment metadata may only be changed according to existing backend lifecycle rules.</div>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="font-semibold text-slate-950">Configuration</h3>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-xs uppercase tracking-wide text-slate-400">Status</dt><dd className="mt-1 text-sm font-medium capitalize text-slate-800">{assessment.status}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-slate-400">Duration</dt><dd className="mt-1 text-sm text-slate-800">{assessment.duration_seconds ? `${Math.floor(assessment.duration_seconds / 60)} min` : 'Not set'}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-slate-400">Passing Grade (%)</dt><dd className="mt-1 text-sm text-slate-800">{assessment.passing_score}%</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-slate-400">Maximum attempts</dt><dd className="mt-1 text-sm text-slate-800">{assessment.max_attempts}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-slate-400">Question limit</dt><dd className="mt-1 text-sm text-slate-800">{assessment.question_count ?? 'Not set'}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-slate-400">Violation action</dt><dd className="mt-1 text-sm capitalize text-slate-800">{assessment.violation_action}</dd></div>
            </dl>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="font-semibold text-slate-950">Instructions</h3>
            <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{assessment.instructions || 'No instructions'}</p>
          </section>

          <AssessmentQuestionAssignment assessment={assessment} />
          <AssessmentLifecycleTokenPanel assessment={assessment} />
        </div>

        <aside className="h-fit rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="font-semibold text-slate-950">Availability and security</h3>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Available from</dt><dd className="text-right text-slate-800">{assessment.available_from ? new Date(assessment.available_from).toLocaleString() : 'Immediately'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Available until</dt><dd className="text-right text-slate-800">{assessment.available_until ? new Date(assessment.available_until).toLocaleString() : 'No end date'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Fullscreen</dt><dd>{assessment.require_fullscreen ? 'Required' : 'Not required'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Copy/paste</dt><dd>{assessment.disable_copy_paste ? 'Disabled' : 'Allowed'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Results</dt><dd>{assessment.show_results_to_participant ? 'Shown' : 'Hidden'}</dd></div>
          </dl>
        </aside>
      </div>

      {showDelete && (
        <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="delete-assessment-detail-title" className="w-full max-w-md rounded-lg bg-white p-6">
            <h3 id="delete-assessment-detail-title" className="text-lg font-semibold">Delete assessment?</h3>
            <p className="mt-2 text-sm text-slate-500">“{assessment.title}” will be removed from the assessment list.</p>
            {deleteError && <div role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{deleteError}</div>}
            <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setShowDelete(false)} className="h-9 rounded-md border px-3 text-sm">Cancel</button><button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate()} className="h-9 rounded-md bg-red-600 px-3 text-sm text-white disabled:opacity-60">{deleteMutation.isPending ? 'Deleting...' : 'Delete assessment'}</button></div>
          </div>
        </div>
      )}
    </div>
  )
}
